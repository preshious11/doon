// Development only. Fetches current market prices, stores them as latest_prices, then rebuilds the dummy
// signals so their levels sit around today's real prices (otherwise the progress bars make no sense).
// Only runs against a local database (never production). Restore production data first with restore-check.js.
// Usage: ALLOW_DUMMY_SIGNALS=1 DOON_LOCAL_DB_PASSWORD=... node supabase/dev/refresh-dummy-signals.js
const { Client } = require('pg');
const { assertLocalServer } = require('./validation-db');

// Sample signals are for building screens only. They are never scheduled and refuse to run unless asked explicitly.
if (process.env.ALLOW_DUMMY_SIGNALS !== '1') {
  console.error('Refusing to run: set ALLOW_DUMMY_SIGNALS=1 to rebuild the sample signals (local database only).');
  process.exit(1);
}

const host = process.env.DOON_LOCAL_DB_HOST || 'localhost';
const port = Number(process.env.DOON_LOCAL_DB_PORT) || 54329;
const user = process.env.DOON_LOCAL_DB_USER || 'postgres';

async function binance(symbol) {
  const res = await fetch(`https://data-api.binance.vision/api/v3/ticker/24hr?symbol=${symbol.toUpperCase()}`);
  if (!res.ok) throw new Error(`Binance HTTP ${res.status} for ${symbol}`);
  const json = await res.json();
  return { price: Number(json.lastPrice), change: Number(json.priceChangePercent) };
}

// buy/sell, timeframe, hours ago, progress toward next target, status
const open = [
  ['BTC/USDT', 'buy', '1h', 2, 0.45, 'active'],
  ['EUR/USD', 'sell', '4h', 3, 0.3, 'tp1_hit'],
  ['XAU/USD', 'buy', '4h', 5, 0.5, 'active'],
  ['NVDA', 'buy', '1h', 6, 0.35, 'active'],
  ['ETH/USDT', 'sell', '4h', 8, 0.4, 'tp1_hit'],
  ['GBP/JPY', 'sell', '1h', 9, 0.25, 'active'],
  ['AAPL', 'buy', '4h', 11, 0.6, 'active'],
  ['SOL/USDT', 'buy', '1h', 14, 0.2, 'active'],
  ['SLV', 'sell', '1d', 20, 0.3, 'active'],
];
// buy/sell, timeframe, hours since close, outcome, result in R
const closed = [
  ['EUR/USD', 'sell', '4h', 0.4, 'tp3_hit', 2.5],
  ['SOL/USDT', 'buy', '1h', 26, 'stopped', -1],
  ['XAU/USD', 'buy', '4h', 30, 'tp3_hit', 3.1],
  ['DIA', 'sell', '1h', 50, 'tp3_hit', 1.9],
  ['TSLA', 'buy', '4h', 74, 'stopped', -1],
  ['GBP/JPY', 'buy', '4h', 122, 'tp3_hit', 2.4],
  ['ETH/USDT', 'sell', '4h', 218, 'tp3_hit', 2.2],
  ['AAPL', 'buy', '1h', 338, 'stopped', -1],
  ['BTC/USDT', 'buy', '1h', 24, 'tp3_hit', 2.5],
];
// One "step" (the distance from entry to the first target) as a share of price, by market.
const step = { crypto: 0.015, forex: 0.0025, commodity: 0.006, stock: 0.01, index: 0.005 };

(async () => {
  await assertLocalServer(host);
  const db = new Client({
    host, port, user, password: process.env.DOON_LOCAL_DB_PASSWORD, database: 'doon_test',
  });
  await db.connect();
  const assets = (await db.query('select id, symbol, asset_class, quote_provider, quote_symbol, price_decimals from assets')).rows;
  const by = {};
  for (const a of assets) {
    const q = a.quote_provider === 'binance' ? await binance(a.quote_symbol) : (await db.query('select price::float as price, coalesce(change_24h_pct, 0)::float as change from latest_prices where asset_id = $1', [a.id])).rows[0];
    if (!q || !(q.price > 0)) continue;
    by[a.symbol] = { ...a, ...q };
    await db.query(
      `insert into latest_prices (asset_id, price, change_24h_pct, is_sample, fetched_at) values ($1,$2,$3,false,now())
       on conflict (asset_id) do update set price = excluded.price, change_24h_pct = excluded.change_24h_pct, is_sample = false, fetched_at = now()`,
      [a.id, q.price, q.change],
    );
  }

  const round = (a, v) => Number(v.toFixed(a.price_decimals + 1));
  const levels = (a, side, entry) => {
    const t = step[a.asset_class];
    const s = side === 'buy' ? 1 : -1;
    return {
      entry: round(a, entry),
      sl: round(a, entry * (1 - s * t * 0.7)),
      tp1: round(a, entry * (1 + s * t)),
      tp2: round(a, entry * (1 + s * t * 2)),
      tp3: round(a, entry * (1 + s * t * 3)),
    };
  };

  // market_alerts point at signals, so truncating signals would clear them too. Keep and restore them.
  const alerts = (await db.query('select * from market_alerts')).rows;
  await db.query('truncate signal_events, signals cascade');
  for (const a of alerts) {
    await db.query(
      'insert into market_alerts (asset_id,asset_class,headline,body,change_pct,window_minutes,is_sample,created_at) values ($1,$2,$3,$4,$5,$6,$7,$8)',
      [a.asset_id, a.asset_class, a.headline, a.body, a.change_pct, a.window_minutes, a.is_sample, a.created_at],
    );
  }
  const insert = `insert into signals (asset_id,direction,timeframe,entry_price,stop_loss,tp1,tp2,tp3,reward_to_risk,reason,reason_beginner,status,published_at,closed_at,result_r,is_sample)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now() - make_interval(hours => $13::int), $14, $15, true)`;

  for (const [symbol, side, tf, hours, progress, status] of open) {
    const a = by[symbol];
    const t = step[a.asset_class];
    const s = side === 'buy' ? 1 : -1;
    // Place entry so the live price sits `progress` of the way to the next target.
    const reached = status === 'tp1_hit' ? 1 : 0;
    const entry = a.price / (1 + s * t * (reached + progress));
    const l = levels(a, side, entry);
    const reason = symbol === 'BTC/USDT'
      ? 'Bitcoin held above its recent support and is pushing up on rising volume. The entry sits just above that support, so if price falls back under the stop loss, the idea is wrong and the trade closes for a small, planned loss.'
      : `${side === 'buy' ? 'Buy' : 'Sell'} idea on ${symbol} (${tf.toUpperCase()}). Entry near ${l.entry}, stop loss at ${l.sl}, first target ${l.tp1}. If price reaches the stop loss the idea is wrong and the trade closes for a small, planned loss.`;
    await db.query(insert, [a.id, side, tf, l.entry, l.sl, l.tp1, l.tp2, l.tp3, '2.86', reason, symbol === 'BTC/USDT' ? reason : null, status, hours, null, null]);
  }
  for (const [symbol, side, tf, ago, status, r] of closed) {
    const a = by[symbol];
    const l = levels(a, side, a.price * (side === 'buy' ? 0.97 : 1.03));
    await db.query(insert, [a.id, side, tf, l.entry, l.sl, l.tp1, l.tp2, l.tp3, '2.86', `${side === 'buy' ? 'Buy' : 'Sell'} idea on ${symbol} (${tf.toUpperCase()}). Entry near ${l.entry}, stop loss at ${l.sl}, first target ${l.tp1}.`, null, status, Math.round(ago + 6), new Date(Date.now() - ago * 3600000), r]);
  }
  await db.query(`insert into signal_events (signal_id,kind,price,occurred_at) select id,'published',entry_price,published_at from signals`);
  await db.query(`insert into signal_events (signal_id,kind,price,occurred_at) select id,'tp1_hit',tp1,published_at + interval '1 hour' from signals where status in ('tp1_hit','tp2_hit','tp3_hit')`);
  await db.query(`insert into signal_events (signal_id,kind,price,occurred_at) select id,'tp3_hit',tp3,closed_at from signals where status='tp3_hit'`);
  await db.query(`insert into signal_events (signal_id,kind,price,occurred_at) select id,'stopped',stop_loss,closed_at from signals where status='stopped'`);
  const count = (await db.query('select count(*) from signals')).rows[0].count;
  console.log(`prices stored for ${assets.length} assets, ${count} dummy signals rebuilt`);
  await db.end();
})().catch((error) => { console.error(error); process.exit(1); });
