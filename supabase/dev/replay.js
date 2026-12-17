// Replays every migration, in order, on an EMPTY scratch database and then runs the database tests against it.
// It checks that migrations can rebuild an isolated scratch database.
//
//   node supabase/dev/replay.js            replay, test, drop
//   node supabase/dev/replay.js --keep     leave the scratch database for inspection
//   node supabase/dev/replay.js --name doon_test --keep    create a new named validation database
//
// Supabase's own pieces (the auth schema, pg_cron, pg_net, Vault) are replaced by small stand-ins so the migrations can run
// on a plain database. Everything else is the real migration text.
const fs = require('fs');
const path = require('path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { MAX_DIAGNOSTIC_BYTES, parseFixtureDiagnostics, validateFixtureCompletion,
  verifyFixtureSource, fixtureFiles } = require('./fixture-diagnostics');
const {
  FIXTURE_SCHEMA, ValidationError, assertLocalServer, reportValidationFailure, resolveValidationDb, validateDatabase,
  verifyValidationDb, verifyFixturePrivileges, verifyMigrationOwnership, validationSession, validationCli,
} = require('./validation-db');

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
create table net.http_request_queue (id bigint primary key, url text);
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

class FixtureInterruption extends ValidationError {
  constructor() {
    super('Fixture child interrupted.');
  }
}

// The strict child gets only the fixture password; the admin child gets only the migration (owner) password.
function runFixtureChild({ env, database, oid, signal, spawnChild = spawn, readFile = fs.readFileSync,
  timeoutMs = 600000, killGraceMs = 3000, errorLog = console.error, runner = 'strict' }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new FixtureInterruption());
    if (runner !== 'strict' && runner !== 'admin') return reject(new ValidationError('Unknown fixture runner.'));
    const admin = runner === 'admin';
    let child;
    try {
      child = spawnChild(process.execPath, [path.join(__dirname, '..', 'tests', 'run.js'), oid, '--replay',
        ...(admin ? ['--admin'] : [])], {
        env: {
          DOON_TEST_DB_APPROVAL_FILE: env.DOON_TEST_DB_APPROVAL_FILE,
          ...(admin ? { DOON_TEST_DB_MIGRATION_PASSWORD: env.DOON_TEST_DB_MIGRATION_PASSWORD }
            : { DOON_TEST_DB_PASSWORD: env.DOON_TEST_DB_PASSWORD }),
          DOON_TEST_DB_NAME: database,
        },
        stdio: ['ignore', 'ignore', 'pipe'],
      });
    } catch {
      return reject(new ValidationError('Fixture child startup failed.'));
    }
    let bytes = 0;
    const chunks = [];
    let invalidOutput = false;
    let failure;
    let grace;
    let settled = false;
    const discardOutput = () => {
      invalidOutput = true;
      chunks.length = 0;
    };
    child.stderr.on('data', (chunk) => {
      if (settled || invalidOutput) return;
      if (!Buffer.isBuffer(chunk) || chunk.length > MAX_DIAGNOSTIC_BYTES - bytes) {
        discardOutput();
        return;
      }
      if (chunk.length) {
        bytes += chunk.length;
        chunks.push(chunk);
      }
    });
    child.stderr.on('error', discardOutput);
    const finish = (code, exitSignal) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      clearTimeout(grace);
      signal?.removeEventListener('abort', interrupt);
      if (failure) return reject(failure);
      if (exitSignal) return reject(new ValidationError('Fixture child terminated by a signal.'));
      if (![0, 1, 130].includes(code)) return reject(new ValidationError('Fixture child exited unsuccessfully.'));
      const output = invalidOutput ? null : Buffer.concat(chunks, bytes).toString('utf8');
      const readFixture = (file) => readFile(path.join(__dirname, '..', 'tests', file), 'utf8');
      const records = output === null ? null : parseFixtureDiagnostics(output, runner);
      let complete = validateFixtureCompletion(records, code, runner);
      if (code === 0 && complete) {
        try {
          const bodies = new Set();
          for (const file of fixtureFiles.keys()) verifyFixtureSource(file, readFixture(file), bodies);
        } catch {
          complete = false;
        }
      }
      if (!complete) {
        errorLog('Fixture child diagnostics rejected.');
      } else {
        for (const record of records) {
          if (record.phase !== 'operator_interruption') errorLog(JSON.stringify(record));
        }
      }
      if (code === 130) {
        return reject(complete ? new FixtureInterruption()
          : new ValidationError('Fixture child interruption diagnostics were incomplete or inconsistent.'));
      }
      if (code !== 0) return reject(new ValidationError('Fixture child exited unsuccessfully.'));
      resolve(complete);
    };
    const stop = (error) => {
      if (grace || settled) return;
      failure = error;
      grace = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
        child.stderr.destroy();
        child.unref();
        finish(null);
      }, killGraceMs);
      try { child.kill('SIGTERM'); } catch {}
    };
    const interrupt = () => stop(new FixtureInterruption());
    const deadline = setTimeout(() => stop(new ValidationError('Fixture child exceeded its deadline.')), timeoutMs);
    let started = false;
    child.once('spawn', () => { started = true; });
    child.on('error', () => {
      failure ??= new ValidationError(started ? 'Fixture child process failed.' : 'Fixture child startup failed.');
    });
    child.once('close', finish);
    signal?.addEventListener('abort', interrupt, { once: true });
    if (signal?.aborted) interrupt();
  });
}

async function databaseIdentity(client, name) {
  const { rows: [row] } = await client.query(`
    select oid::text as oid, pg_catalog.pg_get_userbyid(datdba) as owner
      from pg_catalog.pg_database where datname = $1
  `, [name]);
  return row;
}

async function lockDatabaseName(client, name) {
  const { rows: [lock] } = await client.query(`
    select pg_catalog.pg_try_advisory_lock(pg_catalog.hashtextextended($1, 0)) as locked
  `, ['doon-validation:' + name]);
  if (lock?.locked !== true) throw new ValidationError('A replay already holds this database name');
}

async function retireDatabase(client, name, retired, created) {
  // Apply the rename under PostgreSQL's database lock. Check the renamed OID before
  // committing so an unexpected object is never moved permanently.
  await client.query('begin');
  try {
    const source = await databaseIdentity(client, name);
    if (source?.oid !== created.oid || source.owner !== created.owner || await databaseIdentity(client, retired)) {
      throw new ValidationError('Scratch database identity changed before cleanup');
    }
    await client.query('alter database ' + name + ' rename to ' + retired);
    const moved = await databaseIdentity(client, retired);
    if (moved?.oid !== created.oid || moved.owner !== created.owner) {
      throw new ValidationError('Scratch database identity changed during cleanup');
    }
    await client.query('alter database ' + retired + ' allow_connections false');
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  }

  // Retirement names are private to this invocation and reserved from replay inputs.
  const moved = await databaseIdentity(client, retired);
  if (moved?.oid !== created.oid || moved.owner !== created.owner) {
    throw new ValidationError('Retired database identity changed before cleanup');
  }
  await client.query('drop database ' + retired);
}

async function prepareScratch(Client, config, name, created, signal) {
  const connection = { ...config.admin, database: name };
  signal?.throwIfAborted();
  const session = validationSession(Client, connection, signal);
  try {
    const { client } = session;
    await client.connect();
    await verifyValidationDb(client, connection, config, created.oid);
    signal?.throwIfAborted();
    await client.query(`
      revoke create on schema public from public;
      grant usage, create on schema public to "${config.migrationRole}";
    `);
  } finally {
    if (!await session.close()) throw new ValidationError('Scratch setup session did not close cleanly');
  }
}

async function grantFixtures(client, config) {
  const fixture = '"' + config.fixtureRole + '"';
  // Object and operation lists correspond to supabase/tests/*.sql. The fixture helper
  // schema keeps the gate_fixture function out of application and definer search paths.
  await client.query(`
    create schema ${FIXTURE_SCHEMA};
    grant usage, create on schema ${FIXTURE_SCHEMA} to ${fixture};
    grant usage on schema public, auth, cron, net, extensions to ${fixture};
    grant select (day) on table public.us_market_holidays to ${fixture};
    grant select (day, close_time) on table public.us_market_early_closes to ${fixture};
    grant execute on function public.build_candidate_facts(public.signal_candidates) to ${fixture};
    grant execute on function public.timeframe_label(public.timeframe) to ${fixture};
    grant execute on function public.signal_override_open() to ${fixture};
    -- Terms-protected invoker views need their dependencies during fixture hydration.
    grant execute on function public.terms_eligible() to ${fixture};
    grant select on public.rule_lessons to ${fixture};
    grant select on ai_prompts, ai_requests_per_day, app_copy, app_errors, app_flags, app_secrets,
      assets, auth.users, candle_final_conflicts, candles, data_sources, economic_events, feed_health, ingest_requests,
      journal_entries, journal_summary, journal_view, latest_prices, lessons, live_record, market_alerts,
      news_article_assets, news_articles, notification_log, notification_settings, operator_alerts,
      operator_settings, operator_status, operator_outcome_status, pipeline_requests, pipeline_timeout_report, platforms, profiles,
      provider_alerts, provider_calls, provider_limits, push_deliveries, push_delivery_report, push_tokens,
      results_equity_curve, results_scope, results_strict, results_summary, rule_explainers, rule_lessons, rule_lessons_current,
      rule_runs, self_check_results, signal_audit, signal_candidates, signal_events, signal_gate_reports,
      signal_history, signal_marks, signal_performance, signal_stats, signal_stats_global, signals,
      sources, user_markets, user_platforms, vetting_settings, watchlist_items, weekly_summary to ${fixture};
    grant insert on ai_requests, app_copy, assets, auth.users, candles, cron.job_run_details, data_sources,
      economic_events, ingest_requests, journal_entries, latest_prices, lessons, market_alerts,
      net._http_response, news_article_assets, news_articles, notification_log, notification_settings,
      operator_settings, pipeline_requests, profiles, provider_calls, push_tokens, signal_candidates,
      signal_events, signals, user_markets, user_platforms, watchlist_items to ${fixture};
    grant update on alert_settings, app_flags, assets, candles, journal_entries, latest_prices, lessons,
      notification_settings, profiles, provider_limits, push_deliveries, push_tokens, signal_candidates,
      signals, sources, user_markets, user_platforms, vetting_settings, watchlist_items to ${fixture};
    grant delete on candles, feed_health, ingest_requests, journal_entries, latest_prices, market_alerts,
      news_articles, notification_log, notification_settings, operator_alerts, profiles, provider_calls,
      push_tokens, rule_runs, self_check_results, signal_candidates, signal_events, signals, user_markets,
      user_platforms, watchlist_items to ${fixture};
    grant insert (id,verifier) on push_installations to ${fixture};
    grant select on operator_alert_attempts to ${fixture};
    grant insert(requested_at,finished_at,outcome) on pipeline_runs to ${fixture};
    grant select on alert_settings to ${fixture};
    grant usage on sequence cron.job_run_details_runid_seq to ${fixture};
  `);
  const routines = `accept_candle_response accept_terms approve_candidate assert_credit_budget asset_cache_ttl asset_data_unavailable asset_needs_refresh
    atr_last audited_signal_change audited_signal_delete audited_signal_result_change backfill_market_order
    build_derived_4h build_levels candle_outcome check_live_entries circuit_check
    close_out_explanations close_signal close_signal_manual collect_candidates current_legal daily_self_check
    delete_my_account detect_event_alerts detect_move_alerts dispatch_operator_alerts dispatch_pending_pushes
    edit_explanation ema_series gate_check gate_replay_report get_secret ingest_candles invoke_run_pipeline
    is_weekend_forex_bar lesson_word_count market_bar_close market_open_at next_observed_bar parse_binance parse_bybit parse_gate parse_twelvedata
    passes_confirmation pause_provider process_feed_response publish_approved publish_gate publish_gate_at quiet_market_summary
    r_multiple raise_operator_alert reading_minutes_for reconcile_pipeline_requests reconcile_push_deliveries
    record_provider_call refresh_asset_quote refresh_signal_marks refresh_staleness regenerate_explanation
    reject_candidate report_app_error reserve_credits results_metrics rule_breakout rule_ema_cross run_alert_detector
    store_finnhub_stock_quote store_news tf_interval track_outcomes trim_old_candles upsert_candles upsert_external_quote_and_candidate vet_candidate write_market_quote
    vet_pending weekly_review check_signal_pipeline results_metrics`.split(/\s+/);
  const { rows } = await client.query(`
    select pg_catalog.format('grant execute on function %s to %I', p.oid::regprocedure, $2::text) as statement
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proowner = current_user::regrole and p.proname = any($1::name[])
  `, [routines, config.fixtureRole]);
  if (rows.length) await client.query(rows.map(({ statement }) => statement).join(';\n'));
  // The immutability case must reach the TRUNCATE trigger, including with CASCADE.
  const { rows: [truncate] } = await client.query(`
    with recursive targets(oid) as (
      select 'public.signals'::regclass::oid
      union select c.conrelid from pg_catalog.pg_constraint c join targets t on t.oid = c.confrelid
        where c.contype = 'f'
    )
    select pg_catalog.format('grant truncate on %s to %I', string_agg(oid::regclass::text, ', '), $1::text)
      as statement from targets
  `, [config.fixtureRole]);
  await client.query(truncate.statement);
}

async function migrateScratch(Client, config, created, signal, readFile, listFiles) {
  const connection = config.migration;
  signal?.throwIfAborted();
  const session = validationSession(Client, connection, signal);
  try {
    const { client } = session;
    await client.connect();
    await verifyValidationDb(client, connection, config, created.oid);
    signal?.throwIfAborted();
    await client.query(STANDINS);
    const dir = path.join(__dirname, '..', 'migrations');
    const files = listFiles(dir).filter((file) => /^[0-9a-z_]+\.sql$/.test(file)).sort();
    if (!files.length) throw new ValidationError('No migrations found for validation replay');
    for (const file of files) {
      signal?.throwIfAborted();
      const sql = readFile(path.join(dir, file), 'utf8')
        .replace(/^create extension if not exists (pg_net|pg_cron)[^;]*;/gim, '-- (stand-in)');
      try {
        await client.query(sql);
      } catch {
        throw new ValidationError('Migration replay failed at ' + file);
      }
    }
    signal?.throwIfAborted();
    await client.query(`
      insert into latest_prices (asset_id, price, change_24h_pct, fetched_at, is_sample)
      select id, 1, 0, now(), false from assets on conflict (asset_id) do nothing
    `);
    // Validation-only patch: in production, signal_override_open() checks current_user = 'postgres'.
    // The migration owner here is doon_migrations, so patch the function to check the actual function
    // owner instead.  This patch is never shipped as a migration; production keeps the original.
    await client.query(`
      CREATE OR REPLACE FUNCTION public.signal_override_open() RETURNS boolean
        LANGUAGE sql STABLE AS $$
          SELECT coalesce(current_setting('doon.audited_override', true), '') = 'on'
            AND current_user = pg_catalog.pg_get_userbyid(
                (SELECT proowner FROM pg_catalog.pg_proc
                 WHERE proname = 'audited_signal_change'
                   AND pronamespace = 'public'::regnamespace LIMIT 1))
        $$
    `);
    await verifyMigrationOwnership(client, config);
    await grantFixtures(client, config);
    await verifyFixturePrivileges(client, config);
  } finally {
    if (!await session.close()) throw new ValidationError('Scratch migration session did not close cleanly');
  }
}

async function runReplay({ env, argv = [], Client, signal, readFile = fs.readFileSync,
  listFiles = fs.readdirSync, runFixtures = runFixtureChild, log = console.log, errorLog = console.error, lookup } = {}) {
  let admin;
  let config;
  let controlOid;
  let name;
  let retired;
  let created;
  let createAttempted = false;
  let status = 1;
  let keep = false;
  let childInterrupted = false;
  try {
    keep = argv.includes('--keep');
    const names = argv.filter((value) => value !== '--keep');
    if (names.length && (names.length !== 2 || names[0] !== '--name')) {
      throw new ValidationError('Usage: replay.js [--name <validation database>] [--keep]');
    }
    const runId = randomUUID().replace(/-/g, '');
    name = validateDatabase(names[1] ?? 'doon_replay_' + runId);
    retired = 'doon_replay_retired_' + runId;
    config = resolveValidationDb(env, { replay: true, database: name, readFile });
    await assertLocalServer(config.admin.host, lookup);
    signal?.throwIfAborted();
    // Keep this control session available for cleanup after a handled interruption.
    admin = validationSession(Client, config.admin);
    const { client } = admin;
    await client.connect();
    controlOid = await verifyValidationDb(client, config.admin, config);
    signal?.throwIfAborted();
    await lockDatabaseName(client, name);
    if (await databaseIdentity(client, name)) throw new ValidationError('Replay refuses an existing database name');
    signal?.throwIfAborted();
    createAttempted = true;
    await client.query('create database ' + name + ' template template0 allow_connections false');
    const identity = await databaseIdentity(client, name);
    if (typeof identity?.oid !== 'string' || !/^[1-9][0-9]*$/.test(identity.oid) || identity.owner !== config.replayRole) {
      throw new ValidationError('Could not establish ownership of the newly created scratch database');
    }
    created = identity;
    log('Scratch database created: ' + name);
    signal?.throwIfAborted();
    await client.query(`
      revoke all on database ${name} from public;
      grant connect, create, temp on database ${name} to "${config.migrationRole}";
      alter database ${name} allow_connections true;
    `);
    await prepareScratch(Client, config, name, created, signal);
    await migrateScratch(Client, config, created, signal, readFile, listFiles);
    signal?.throwIfAborted();
    await client.query(`grant connect on database ${name} to "${config.fixtureRole}"`);
    // Both runners always run, so one report shows the result of each.
    const outcomes = [];
    for (const runner of ['strict', 'admin']) {
      signal?.throwIfAborted();
      log(runner === 'strict' ? 'Strict runner (restricted fixture role):' : 'Admin runner (owner login, reviewed list):');
      try {
        outcomes.push(await runFixtures({ env, database: name, oid: created.oid, signal, readFile, errorLog, runner }) === true);
      } catch (error) {
        if (error instanceof FixtureInterruption || signal?.aborted) throw error;
        reportValidationFailure(errorLog, error);
        outcomes.push(false);
      }
    }
    if (!outcomes.every(Boolean)) {
      throw new ValidationError('Replay SQL fixtures failed.');
    }
    signal?.throwIfAborted();
    log('Migration replay and fixtures passed.');
    status = 0;
  } catch (error) {
    childInterrupted = error instanceof FixtureInterruption;
    if (!signal?.aborted && !childInterrupted) reportValidationFailure(errorLog, error);
  } finally {
    // Retention is provisional until the control session closes successfully.
    if (created && keep && status === 0 && !signal?.aborted) {
      const closed = await admin.close();
      admin = undefined;
      if (!closed) {
        errorLog('Replay control session did not close cleanly.');
        status = 1;
      }
    }
    if (created && (!keep || status !== 0 || signal?.aborted)) {
      try {
        if (!admin) {
          // Closing the original session releases its lock. Reacquire it and
          // check the original identities before touching the scratch name.
          admin = validationSession(Client, config.admin);
          await admin.client.connect();
          await verifyValidationDb(admin.client, config.admin, config, controlOid);
          await lockDatabaseName(admin.client, name);
        }
        await retireDatabase(admin.client, name, retired, created);
        log('Scratch database removed: ' + name);
      } catch {
        errorLog('Cleanup could not confirm removal. Owner review required for ' + name + ' or ' + retired + '.');
        status = 1;
      }
    } else if (!created && createAttempted) {
      errorLog('Creation outcome or ownership is uncertain. Owner review required for ' + name + '.');
    }
    if (admin && !await admin.close()) {
      errorLog('Replay control session did not close cleanly.');
      status = 1;
    }
  }
  if (signal?.aborted || childInterrupted) {
    errorLog('Replay interrupted.');
    return 130;
  }
  // No asynchronous work follows the retention decision.
  if (created && keep && status === 0) log('Scratch database retained: ' + name);
  return status;
}

if (require.main === module) {
  validationCli((signal) => runReplay({
    env: process.env, argv: process.argv.slice(2), Client: require('pg').Client, signal,
  })).catch((error) => {
    reportValidationFailure(console.error, error);
    process.exitCode = 1;
  });
}

module.exports = { runReplay, runFixtureChild };
