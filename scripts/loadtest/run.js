// Load test on the scratch database only (refuses anything else): 10,000 users, 1,000 open signals (plus 4,000 closed), 50 notifications per user for today.
// Usage: node scripts/loadtest/run.js [--seed] [--measure] [--users 10000]
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
function env(n) {
  const f = path.join(__dirname, '..', '..', '.env.local');
  const l = fs.readFileSync(f, 'utf8').split(/\r?\n/).find((x) => x.startsWith(n + '='));
  return l ? l.slice(n.length + 1).trim() : undefined;
}
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const USERS = Number(arg('--users', 10000));
const connect = async () => {
  const c = new Client({ host: env('SUPABASE_DB_HOST'), port: 5432, user: env('SUPABASE_DB_USER'), password: env('SUPABASE_DB_PASSWORD'), database: 'doon_test', ssl: { rejectUnauthorized: false }, statement_timeout: 600000 });
  await c.connect();
  await c.query('set statement_timeout = 0');
  await c.query('set default_transaction_read_only = off');
  return c;
};
const ms = (t0) => Math.round(Number(process.hrtime.bigint() - t0) / 1e6);

async function seed(c) {
  const t = process.hrtime.bigint();
  await c.query("set session_replication_role = replica");
  await c.query(`insert into auth.users (id, email) select gen_random_uuid(), 'lt' || g || '@load.test' from generate_series(1, ${USERS}) g on conflict do nothing`);
  await c.query(`insert into profiles (id, created_at, onboarding_completed_at) select id, now() - interval '30 days', now() - interval '30 days' from auth.users where email like 'lt%@load.test' on conflict (id) do update set created_at = excluded.created_at`);
  await c.query(`insert into user_markets (user_id, asset_class) select u.id, k from auth.users u cross join lateral (select unnest((array['crypto','forex','stock','index','commodity']::asset_class[])) k order by random() limit 3) m(k) where u.email like 'lt%@load.test' and not exists (select 1 from user_markets x where x.user_id = u.id)`);
  await c.query(`insert into notification_settings (user_id) select id from auth.users where email like 'lt%@load.test' on conflict do nothing`);
  await c.query(`insert into push_tokens (user_id, token, device_platform) select id, 'ExponentPushToken[lt' || replace(id::text, '-', '') || ']', 'android' from auth.users where email like 'lt%@load.test' on conflict do nothing`);
  const assets = (await c.query("select count(*)::int n from assets where is_active")).rows[0].n;
  await c.query(`insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, is_sample, published_at, entry_reached_at, closed_at, result_r, highest_tp, rule, expires_at)
    select a.id, case when (g / (${assets} * 3)) % 2 = 0 then 'buy' else 'sell' end::direction, (array['1h','4h','1d'])[1 + (g / ${assets}) % 3]::timeframe,
           100, case when (g / (${assets} * 3)) % 2 = 0 then 97 else 103 end, case when (g / (${assets} * 3)) % 2 = 0 then 103 else 97 end, case when (g / (${assets} * 3)) % 2 = 0 then 106 else 94 end, case when (g / (${assets} * 3)) % 2 = 0 then 109 else 91 end,
           (case when g <= 1000 then 'active' else (array['stopped','tp3_hit','expired','cancelled'])[1 + g % 4] end)::signal_status, false,
           now() - (g || ' minutes')::interval * 7, case when g % 7 = 0 then null else now() - (g || ' minutes')::interval * 7 + interval '1 hour' end,
           case when g <= 1000 then null else now() - (g || ' minutes')::interval * 7 + interval '5 hours' end,
           case when g <= 1000 or g % 4 = 3 then null else (array[-1, 2.5, 0])[1 + g % 3] end, 0, (array['ema_cross','breakout'])[1 + g % 2], now() + interval '2 days'
    from generate_series(1, 5000) g join lateral (select id from assets where is_active order by id offset (g % ${assets}) limit 1) a on true`);
  await c.query(`insert into journal_entries (user_id, signal_id) select u.id, s.id from (select id from auth.users where email like 'lt%@load.test' order by id limit 2000) u cross join lateral (select id from signals where status = 'stopped' order by random() limit 5) s on conflict do nothing`);
  await c.query(`insert into notification_log (user_id, kind, ref_id, status, title, body, sent_at) select u.id, 'new_signal', null, 'sent', 'Load test', 'Load test', date_trunc('day', now()) + (random() * interval '20 hours') from auth.users u cross join generate_series(1, 50) where u.email like 'lt%@load.test'`);
  await c.query('analyze');
  console.log('seeded in', ms(t), 'ms');
}

async function seedLog(c) {
  const ids = (await c.query("select id from auth.users where email like 'lt%@load.test' order by id")).rows.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 1000) {
    await c.query("insert into notification_log (user_id, kind, ref_id, status, title, body, sent_at) select u, 'new_signal', null, 'sent', 'Load test', 'Load test', date_trunc('day', now()) + (random() * interval '20 hours') from unnest($1::uuid[]) u cross join generate_series(1, 50)", [ids.slice(i, i + 1000)]);
  }
}

async function timed(c, label, sql, params = [], runs = 5) {
  const out = [];
  for (let i = 0; i < runs; i += 1) {
    const uid = (await c.query("select id::text from auth.users where email = 'lt' || $1 || '@load.test'", [String(1 + i * 97)])).rows[0].id;
    await c.query('begin');
    await c.query('set local role authenticated');
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
    const t = process.hrtime.bigint();
    const r = await c.query(sql, params);
    out.push(ms(t));
    await c.query('rollback');
    if (i === 0) out.rows = r.rowCount;
  }
  const sorted = [...out].sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length / 2)];
  console.log(`${label.padEnd(34)} median ${String(med).padStart(5)} ms  max ${String(sorted[sorted.length - 1]).padStart(5)} ms  rows ${out.rows}${med > 300 ? '   <-- OVER 300 ms' : ''}`);
  return med;
}

async function measure(c) {
  console.log('--- app queries as a signed-in user (RLS applied) ---');
  await timed(c, 'assets + prices', "select a.*, row_to_json(p) lp from assets a left join latest_prices p on p.asset_id = a.id where a.is_active order by a.symbol");
  await timed(c, 'signals: all open', "select * from signals where status in ('active','tp1_hit','tp2_hit') order by published_at desc");
  await timed(c, 'signals: latest 1000 closed', "select * from signals where status not in ('active','tp1_hit','tp2_hit') order by published_at desc limit 1000");
  await timed(c, 'signal_events latest 100', 'select * from signal_events order by occurred_at desc limit 100');
  await timed(c, 'signal_marks', 'select signal_id, price, candle_open_time from signal_marks');
  await timed(c, 'signal_stats', 'select * from signal_stats');
  await timed(c, 'stats: results_strict', 'select * from results_strict');
  await timed(c, 'stats: results_summary', 'select * from results_summary');
  await timed(c, 'stats: live_record', 'select * from live_record');
  await timed(c, 'journal_view', 'select * from journal_view order by created_at desc');
  await timed(c, 'journal_summary', 'select * from journal_summary');
  console.log('--- push fan-out ---');
  const sigId = (await c.query("select id from signals where status = 'active' and not is_sample order by published_at limit 1")).rows[0].id;
  await c.query("delete from notification_log where title = 'Load test'");
  await seedLog(c);
  const t = process.hrtime.bigint();
  await c.query("insert into signal_events (signal_id, kind, note) values ($1, 'published', 'load test')", [sigId]);
  const queued = (await c.query("select count(*)::int n from notification_log where ref_id = $1 and status = 'pending'", [sigId])).rows[0].n;
  console.log(`queueing one published signal for the user base: ${ms(t)} ms, ${queued} notifications queued`);
  let per = 0;
  try {
    const t2 = process.hrtime.bigint();
    await c.query('select dispatch_pending_pushes()');
    per = (await c.query("select count(*)::int n from notification_log where status = 'sent' and sent_at > now() - interval '1 minute' and ref_id = $1", [sigId])).rows[0].n;
    console.log(`one dispatch run: ${ms(t2)} ms, ${per} notifications handed to the push service`);
  } catch (e) { console.log('dispatch run failed here:', e.message); }
  if (per > 0) console.log(`at one run a minute, ${queued} notifications take about ${Math.ceil(queued / per)} minutes`);
}

(async () => {
  const c = await connect();
  if (process.argv.includes('--seed')) await seed(c);
  if (process.argv.includes('--measure')) await measure(c);
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
