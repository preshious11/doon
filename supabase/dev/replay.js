// Replays every migration, in order, on an EMPTY scratch database and then runs the database tests against it.
// It proves the migration files alone rebuild the database. The scratch database is dropped at the end.
//
//   node supabase/dev/replay.js            replay, test, drop
//   node supabase/dev/replay.js --keep     leave the scratch database for inspection
//   node supabase/dev/replay.js --name doon_test --keep    (re)build the standing test database that `npm run test:db` uses
//
// Supabase's own pieces (the auth schema, pg_cron, pg_net, Vault) are replaced by small stand-ins so the migrations can run
// on a plain database. Everything else is the real migration text.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { Client } = require('pg');

function env(name) {
  if (process.env[name]) return process.env[name];
  const file = path.join(__dirname, '..', '..', '.env.local');
  if (!fs.existsSync(file)) return undefined;
  const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((l) => l.startsWith(`${name}=`));
  return line ? line.slice(name.length + 1).trim() : undefined;
}

const base = {
  host: env('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com',
  port: 5432,
  user: env('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd',
  password: env('SUPABASE_DB_PASSWORD'),
  ssl: { rejectUnauthorized: false },
};

const STANDINS = `
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  created_at timestamptz not null default now(),
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  email_confirmed_at timestamptz,
  is_anonymous boolean not null default false,
  instance_id uuid,
  aud text, role text
);
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;

create schema net;
create sequence net.req_seq;
create table net._http_response (
  id bigint primary key, status_code int, content_type text, headers jsonb, content text,
  timed_out boolean, error_msg text, created timestamptz not null default now()
);
create function net.http_get(url text, params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language sql as $$ select nextval('net.req_seq') $$;
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language sql as $$ select nextval('net.req_seq') $$;

create schema cron;
create table cron.job (jobid bigserial primary key, schedule text, command text, jobname text unique, active boolean default true);
create table cron.job_run_details (runid bigserial primary key, jobid bigint, status text, start_time timestamptz, return_message text);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language plpgsql as $$
declare id bigint;
begin
  insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid into id;
  return id;
end $$;
create function cron.unschedule(job_name text) returns boolean language plpgsql as $$
begin delete from cron.job where jobname = job_name; return found; end $$;

create schema vault;
create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, description text, secret text, created_at timestamptz not null default now());
create view vault.decrypted_secrets as select id, name, description, secret as decrypted_secret, created_at from vault.secrets;
create function vault.create_secret(new_secret text, new_name text default null, new_description text default '') returns uuid language sql as $$
  insert into vault.secrets (secret, name, description) values (new_secret, new_name, new_description) returning id
$$;

create publication supabase_realtime;
`;

(async () => {
  const keep = process.argv.includes('--keep');
  const named = process.argv.indexOf('--name');
  const name = named > -1 ? process.argv[named + 1] : `doon_replay_${Date.now()}`;
  // Only a database whose name starts with doon_test or doon_replay_ may be created or dropped here. Production is called postgres.
  if (!/^doon_(test|replay_)[a-z0-9_]*$/.test(name)) throw new Error(`refusing to touch a database called "${name}"`);
  const admin = new Client({ ...base, database: 'postgres' });
  await admin.connect();
  if (named > -1) {
    await admin.query(`select pg_terminate_backend(pid) from pg_stat_activity where datname = '${name}' and pid <> pg_backend_pid()`);
    await admin.query(`drop database if exists ${name} with (force)`);
  }
  await admin.query(`create database ${name}`);
  console.log(`scratch database ${name} created (empty)`);
  const db = new Client({ ...base, database: name });
  await db.connect();
  let ok = true;
  try {
    await db.query(STANDINS);
    const dir = path.join(__dirname, '..', 'migrations');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    let applied = 0;
    for (const file of files) {
      // pg_cron and pg_net are replaced by the stand-ins above.
      const sql = fs.readFileSync(path.join(dir, file), 'utf8').replace(/^create extension if not exists (pg_net|pg_cron)[^;]*;/gim, '-- (stand-in)');
      try {
        await db.query(sql);
        applied += 1;
      } catch (e) {
        ok = false;
        console.log(`  FAIL ${file}\n       ${e.message}`);
        break;
      }
    }
    console.log(`migrations applied: ${applied} of ${files.length}`);
    if (ok) {
      // Production gets a latest_prices row for each asset from the price worker, not from a migration. Seed the same rows here
      // so the tests that read or update a price have one to work on.
      const seeded = await db.query(`insert into latest_prices (asset_id, price, change_24h_pct, fetched_at, is_sample)
        select id, 1, 0, now(), false from assets on conflict (asset_id) do nothing`);
      console.log(`seeded ${seeded.rowCount} price rows the price worker would have written`);
      const stats = (await db.query(`select
        (select count(*) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE') tables,
        (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public') functions,
        (select count(*) from cron.job) cron_jobs`)).rows[0];
      console.log(`rebuilt: ${stats.tables} tables, ${stats.functions} functions, ${stats.cron_jobs} scheduled jobs`);
    }
  } finally {
    await db.end();
  }
  let testsOk = true;
  if (ok) {
    console.log('\nrunning the database tests against the replayed database');
    const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'tests', 'run.js')], {
      env: { ...process.env, DOON_DB: name, SUPABASE_DB_PASSWORD: base.password },
      encoding: 'utf8',
    });
    const lines = result.stdout.split('\n').filter((l) => /FAIL|SKIP|skip|passed|failed/.test(l) || /^\s+\S/.test(l) && /FAIL/.test(l));
    console.log(lines.join('\n') || result.stdout.slice(-600));
    if (result.stderr) console.log(result.stderr.slice(0, 600));
    testsOk = result.status === 0;
  }
  if (!keep) {
    // The connection pooler keeps a session open for a few seconds, so dropping is retried.
    for (let attempt = 0; attempt < 15; attempt += 1) {
      await admin.query(`select pg_terminate_backend(pid) from pg_stat_activity where datname = '${name}' and pid <> pg_backend_pid()`);
      try {
        await admin.query(`drop database ${name}`);
        break;
      } catch (e) {
        if (attempt === 14) throw e;
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
    console.log(`scratch database dropped`);
  } else {
    console.log(`kept: ${name}`);
  }
  await admin.end();
  process.exitCode = ok && testsOk ? 0 : 1;
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
