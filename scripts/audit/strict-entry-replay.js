// Read-only. Replays every non-sample signal against stored candles with the live tracker's rule:
// the first candle checked is the one that opens when the signal candle closes; an entry counts only if a candle trades through the entry price.
// Usage: node scripts/audit/strict-entry-replay.js [out.json]
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { assertLocalServer } = require('../../supabase/dev/validation-db.js');
function env(n) {
  if (process.env[n]) return process.env[n];
  const f = path.join(__dirname, '..', '..', '.env.local');
  const l = fs.readFileSync(f, 'utf8').split(/\r?\n/).find((x) => x.startsWith(n + '='));
  return l ? l.slice(n.length + 1).trim() : undefined;
}
const IV = { '15m': 15, '1h': 60, '4h': 240, '1d': 1440 };
const rMult = (dir, e, sl, x) => Math.round(((dir === 'buy' ? x - e : e - x) / Math.abs(e - sl)) * 100) / 100;
(async () => {
  await assertLocalServer(env('SUPABASE_DB_HOST') || 'localhost');
  const c = new Client({ host: env('SUPABASE_DB_HOST'), port: 5432, user: env('SUPABASE_DB_USER'), password: env('SUPABASE_DB_PASSWORD'), database: process.argv[3] || 'postgres', ssl: { rejectUnauthorized: false } });
  await c.connect();
  if ((process.argv[3] || 'postgres') === 'postgres') await c.query('set default_transaction_read_only = on');
  const sigs = (await c.query(`select s.*, k.candle_open_time as cand_open, a.symbol from signals s left join signal_candidates k on k.id = s.candidate_id join assets a on a.id = s.asset_id where not s.is_sample order by s.published_at`)).rows;
  const live = new Set((await c.query(`select distinct signal_id from signal_events where kind = 'entry_reached' and note = 'live price'`)).rows.map((r) => r.signal_id));
  const out = [];
  let agree = 0;
  for (const s of sigs) {
    const buy = s.direction === 'buy';
    const ent = +s.entry_price, sl = +s.stop_loss;
    const tps = [+s.tp1, s.tp2 == null ? null : +s.tp2, s.tp3 == null ? null : +s.tp3];
    const lastTp = s.tp3 != null ? 3 : s.tp2 != null ? 2 : 1;
    const ivMs = IV[s.timeframe] * 60000;
    const from = s.cand_open ? new Date(s.cand_open).getTime() + ivMs : new Date(s.published_at).getTime();
    const cs = (await c.query(`select open_time, high, low from candles where asset_id = $1 and timeframe = $2 and is_final and open_time >= $3 order by open_time`, [s.asset_id, s.timeframe, new Date(from)])).rows;
    const expMs = s.expires_at ? new Date(s.expires_at).getTime() : Infinity;
    let entered = false, tp = 0, res = null, entAt = null;
    for (const k of cs) {
      const close = new Date(k.open_time).getTime() + ivMs;
      if (close > expMs + 6 * 60000) break;
      const hi = +k.high, lo = +k.low;
      const stopHit = buy ? lo <= sl : hi >= sl;
      if (!entered) {
        if (lo <= ent && hi >= ent) { entered = true; entAt = close; if (stopHit) { res = { status: 'stopped', exit: sl, at: close }; break; } }
        else if (buy ? hi >= tps[0] : lo <= tps[0]) { res = { status: 'cancelled', at: close }; break; }
        else continue;
      } else if (stopHit) { res = { status: 'stopped', exit: sl, at: close }; break; }
      let top = 0;
      for (let i = 0; i < 3; i++) { const t = tps[i] ?? tps[i - 1] ?? tps[0]; if (buy ? hi >= t : lo <= t) top = i + 1; }
      if (top > tp) tp = top;
      if (tp >= 3 || (tp === 2 && s.tp3 == null) || (tp === 1 && s.tp2 == null)) { res = { status: 'tp3_hit', exit: tps[2] ?? tps[1] ?? tps[0], at: close }; break; }
    }
    const open = ['active', 'tp1_hit', 'tp2_hit'].includes(s.status);
    if (!res) {
      if (s.expires_at && Date.now() > expMs) res = entered ? { status: 'expired', exit: null } : { status: 'cancelled' };
      else res = { status: tp === 2 ? 'tp2_hit' : tp === 1 ? 'tp1_hit' : 'active' };
    }
    const row = { id: s.id, symbol: s.symbol, tf: s.timeframe, provenance: s.provenance, live_entry: live.has(s.id), old_status: s.status, old_tp: s.highest_tp || 0, old_r: s.result_r == null ? null : +s.result_r, old_entry_at: s.entry_reached_at,
      new_status: res.status, new_tp: tp, new_entered: entered };
    row.new_r = res.status === 'cancelled' ? null : (res.exit != null ? rMult(s.direction, ent, sl, res.exit) : null);
    row.differs = row.old_status !== row.new_status || (open === false && row.old_tp !== row.new_tp && res.status !== 'cancelled' && false);
    // the two questions that matter for the record: was it entered, and did the status change
    row.old_entered = s.entry_reached_at != null;
    row.entry_differs = row.old_entered !== entered && !(!entered && !row.old_entered);
    if (row.differs || row.entry_differs) out.push(row); else agree++;
  }
  console.log('signals', sigs.length, 'agree', agree, 'differ', out.length);
  const by = {};
  for (const r of out) { const k = `${r.old_status}->${r.new_status} (entered ${r.old_entered}->${r.new_entered})`; by[k] = (by[k] || 0) + 1; }
  console.log(by);
  fs.writeFileSync(process.argv[2] || 'strict-entry-replay.json', JSON.stringify(out, null, 1));
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
