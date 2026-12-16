// Prints signal_stats for every real user (the view depends on who is signed in), plus a hash of all published signals' levels and results.
// Usage: node supabase/dev/stats-proof.js > before.txt ; run again after a migration ; diff the two files.
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { check, record } = require('./prod-gate.js');
function env(n) {
  if (process.env[n]) return process.env[n];
  const f = path.join(__dirname, '..', '..', '.env.local');
  if (!fs.existsSync(f)) return undefined;
  const l = fs.readFileSync(f, 'utf8').split(/\r?\n/).find((x) => x.startsWith(n + '='));
  return l ? l.slice(n.length + 1).trim() : undefined;
}
(async () => {
  await check({ operation: 'stats-proof', expectedMb: 2 });
  const c = new Client({ host: env('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com', port: 5432, user: env('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd', password: env('SUPABASE_DB_PASSWORD'), database: 'postgres', ssl: { rejectUnauthorized: false } });
  await c.connect();
  const users = (await c.query('select id from profiles order by id')).rows;
  for (const u of users) {
    await c.query('begin');
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: u.id, role: 'authenticated' })]);
    await c.query('set local role authenticated');
    const r = await c.query('select * from signal_stats order by period, asset_class, symbol');
    await c.query('rollback');
    console.log(u.id, r.rows.length, require('crypto').createHash('md5').update(JSON.stringify(r.rows)).digest('hex'));
    console.log(JSON.stringify(r.rows));
  }
  const s = await c.query(`select count(*) n, md5(string_agg(concat_ws('|', id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, result_r, closed_at, highest_tp), ',' order by id)) h from signals where status in ('tp3_hit','stopped','expired','cancelled')`);
  console.log('closed signals', JSON.stringify(s.rows[0]));
  const lv = await c.query(`select count(*) n, md5(string_agg(concat_ws('|', id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3), ',' order by id)) h from signals`);
  console.log('levels of all signals', JSON.stringify(lv.rows[0]));
  record('stats-proof', 2 * 1024 * 1024); // ~2 MB: reads signal_stats per user and signal level hashes
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
