// Prepares the throwaway walk user: back-dates the profile so Stats has records, and optionally limits markets.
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
  const c = new Client({ host: env('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com', port: 5432, user: env('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd', password: env('SUPABASE_DB_PASSWORD'), database: 'postgres', ssl: { rejectUnauthorized: false } });
  await c.connect();
  const cols = (await c.query("select column_name from information_schema.columns where table_name='profiles' order by ordinal_position")).rows.map((r) => r.column_name);
  console.log(cols.join(', '));
  const mode = process.argv[2];
  if (mode === 'backdate') {
    const r = await c.query(`update profiles set created_at = now() - interval '60 days' where id = (select id from auth.users where email = '${process.env.WALK_EMAIL || 'walk3@doon.test'}')`);
    console.log('backdated rows', r.rowCount);
  }
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
