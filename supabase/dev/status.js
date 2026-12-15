// The owner's status view: node supabase/dev/status.js   (read-only; shows operator_status, the weekly summary and unsent alerts)
const { report } = require('./operator-connection');
report(async c => {
  const s = (await c.query('select * from operator_status')).rows[0];
  const outcomes = (await c.query('select * from operator_outcome_status')).rows[0];
  Object.assign(s, outcomes);
  console.log('STATUS');
  for (const [k, v] of Object.entries(s)) console.log(`  ${k.padEnd(28)} ${typeof v === 'object' && v !== null && !(v instanceof Date) ? JSON.stringify(v) : v}`);
  console.log('\nWEEKLY SUMMARY (since the quality checks, held to the final exit)');
  console.table((await c.query('select dimension, key, closed_signals, closed_last_7_days, strict_net_r, strict_net_r_last_7_days, profit_factor, recommend_pause from weekly_summary')).rows);
  console.log('RECENT OPERATOR ALERT CHANNELS');
  console.table((await c.query('select * from operator_alert_channels order by queued_at desc limit 10')).rows);
});
