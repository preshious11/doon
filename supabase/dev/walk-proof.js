// Counts what a walk with a throwaway user may leave behind. Prints numbers only.
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

function env(n) {
  if (process.env[n]) return process.env[n];
  const file = path.join(__dirname, '..', '..', '.env.local');
  if (!fs.existsSync(file)) return undefined;
  const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((x) => x.startsWith(n + '='));
  return line ? line.slice(n.length + 1).trim() : undefined;
}

(async () => {
  const c = new Client({
    host: env('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com',
    port: 5432,
    user: env('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd',
    password: env('SUPABASE_DB_PASSWORD'),
    database: 'postgres',
    ssl: { rejectUnauthorized: false },
  });
  await c.connect();
  const q = async (sql) => (await c.query(sql)).rows[0];
  console.log({
    test_users: (await q("select count(*)::int n from auth.users where email like 'walk%@doon.test'")).n,
    journal_rows: (await q('select count(*)::int n from journal_entries')).n,
    audit_rows: (await q('select count(*)::int n from signal_audit')).n,
    profiles_walk: (await q("select count(*)::int n from profiles p where not exists (select 1 from auth.users u where u.id = p.id)")).n,
    signals_total: (await q('select count(*)::int n from signals')).n,
  });
  await c.end();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
