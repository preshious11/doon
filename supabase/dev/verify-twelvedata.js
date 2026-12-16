// Read-only verification script for Twelve Data's first live run (after 00:00 UTC reset).
// Does NOT make any live API calls. Checks provider_limits, provider_calls, provider_alerts, and candles.
// Usage: node supabase/dev/verify-twelvedata.js
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { check, record } = require('./prod-gate.js');

function env(name) {
  if (process.env[name]) return process.env[name];
  const file = path.join(__dirname, '..', '..', '.env.local');
  if (!fs.existsSync(file)) return undefined;
  const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((l) => l.startsWith(`${name}=`));
  return line ? line.slice(name.length + 1).trim() : undefined;
}

(async () => {
  await check({ operation: 'verify-twelvedata', expectedMb: 0.5 });
  const client = new Client({
    host: env('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com',
    port: 5432,
    user: env('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd',
    password: env('SUPABASE_DB_PASSWORD'),
    database: 'postgres',
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();

  try {
    const { rows: [lim] } = await client.query(`select * from provider_limits where provider = 'twelvedata'`);
    if (!lim) {
      console.log('FAIL: no twelvedata row in provider_limits.');
      process.exitCode = 1;
      return;
    }
    const { rows: [usage] } = await client.query(`
      select
        coalesce(sum(credits) filter (where called_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'), 0)::int as used_day,
        coalesce(sum(credits) filter (where called_at > now() - interval '1 minute'), 0)::int as used_min,
        count(*) filter (where called_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC')::int as call_count_today
      from provider_calls where provider = 'twelvedata'
    `);
    const { rows: alerts } = await client.query(`
      select day, level, raised_at from provider_alerts
      where provider = 'twelvedata' and day = (now() at time zone 'UTC')::date
      order by level
    `);
    const { rows: candles } = await client.query(`
      select a.symbol, a.asset_class, a.is_stale, c.timeframe, count(c.open_time)::int as bars, max(c.open_time) as latest_bar
      from assets a
      left join candles c on c.asset_id = a.id
      where a.is_active and a.quote_provider = 'twelvedata'
      group by a.symbol, a.asset_class, a.is_stale, c.timeframe
      order by a.asset_class, a.symbol, c.timeframe
    `);

    console.log('=== Twelve Data Credit Ledger ===');
    console.log(`Limit: ${lim.per_minute}/min, ${lim.per_day}/day (reserve ${lim.reserve_pct}%)`);
    console.log(`Used today (UTC): ${usage.used_day}/${lim.per_day} credits across ${usage.call_count_today} calls; last minute: ${usage.used_min}/${lim.per_minute}`);
    if (lim.paused_until && new Date(lim.paused_until) > new Date()) {
      console.log(`PAUSED until ${lim.paused_until} (${lim.paused_reason})`);
    }
    if (usage.used_day >= lim.per_day) {
      console.log('FAIL: Daily credits are already spent for today (UTC). Stopping.');
      process.exitCode = 1;
      return;
    }

    console.log('\n=== Provider Alerts (today UTC) ===');
    if (alerts.length === 0) console.log('None');
    else alerts.forEach((a) => console.log(`  ${a.level}% threshold raised at ${a.raised_at}`));

    console.log('\n=== Candles per Asset & Timeframe ===');
    let withBars = 0;
    candles.forEach((r) => {
      if (r.bars > 0) withBars += 1;
      console.log(`  ${r.symbol.padEnd(10)} ${String(r.timeframe || '-').padEnd(4)} bars=${String(r.bars).padStart(4)}  stale=${r.is_stale}  latest=${r.latest_bar ? new Date(r.latest_bar).toISOString() : 'none'}`);
    });

    const okLedger = usage.used_day <= lim.per_day && usage.used_min <= lim.per_minute;
    const okPaused = !lim.paused_until || new Date(lim.paused_until) <= new Date();
    const okCandles = withBars > 0;
    console.log('\n=== Summary ===');
    console.log(`Ledger within limits: ${okLedger ? 'PASS' : 'FAIL'}`);
    console.log(`Provider active (not paused): ${okPaused ? 'PASS' : 'FAIL'}`);
    console.log(`Candles populated: ${okCandles ? 'PASS' : 'FAIL'}`);
    process.exitCode = okLedger && okPaused && okCandles ? 0 : 1;
  } finally {
    record('verify-twelvedata', 512 * 1024); // ~0.5 MB: reads provider_limits, provider_calls, candles
    await client.end();
  }
})();
