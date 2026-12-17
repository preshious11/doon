// The owner's status view: node supabase/dev/status.js   (read-only; shows operator_status, the weekly summary and unsent alerts)
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { check, record } = require('./prod-gate.js');
function env(n) {
  if (process.env[n]) return process.env[n];
  const l = fs.readFileSync(path.join(__dirname, '..', '..', '.env.local'), 'utf8').split(/\r?\n/).find((x) => x.startsWith(n + '='));
  return l ? l.slice(n.length + 1).trim() : undefined;
}
(async () => {
  await check({ operation: 'status', expectedMb: 0.5 });
  const c = new Client({ host: env('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com', port: 5432, user: env('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd', password: env('SUPABASE_DB_PASSWORD'), database: 'postgres', ssl: { rejectUnauthorized: false } });
  await c.connect();
  await c.query('set default_transaction_read_only = on');
  const s = (await c.query('select * from operator_status')).rows[0];
  const outcomes = (await c.query('select * from operator_outcome_status')).rows[0];
  Object.assign(s, outcomes);
  console.log('STATUS');
  for (const [k, v] of Object.entries(s)) console.log(`  ${k.padEnd(28)} ${typeof v === 'object' && v !== null && !(v instanceof Date) ? JSON.stringify(v) : v}`);
  console.log('\nWEEKLY SUMMARY (since the quality checks, held to the final exit)');
  console.table((await c.query('select dimension, key, closed_signals, closed_last_7_days, strict_net_r, strict_net_r_last_7_days, profit_factor, recommend_pause from weekly_summary')).rows);
  const alerts = (await c.query("select at, kind, severity, status, text from operator_alerts order by at desc limit 8")).rows;
  console.log('LATEST ALERTS'); console.table(alerts);
  record('status', 512 * 1024); // ~0.5 MB: reads operator_status, weekly_summary, operator_alerts
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
