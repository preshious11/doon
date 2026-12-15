const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(file, dependencies = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, require: (name) => {
    if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
    return dependencies[name];
  }, Date, Set, Map, console, process });
  return exports;
}
const scope = load('src/data/market-scope.ts');

test('a missed price deletion reconciles without discarding an observation received during the read', () => {
  const live = load('src/data/live.ts', { react: {} });
  const symbol = 'SYNTHETIC';
  const old = '2026-12-16T01:00:00Z';
  const recent = '2026-12-16T02:00:00Z';
  live.applyStored(symbol, 100, null, old);
  const beforeRequest = live.quoteSnapshot();
  live.applyStored(symbol, 110, null, recent);
  live.applyStored(symbol, 1, null, old);
  live.startLive([{ symbol, latest_prices: null }], beforeRequest);
  assert.equal(live.liveQuote(symbol)?.price, 110);
  live.startLive([{ symbol, latest_prices: null }], live.quoteSnapshot());
  assert.equal(live.liveQuote(symbol), undefined);
});
test('malformed Realtime observations cannot replace verified quotes', () => {
  const live = load('src/data/live.ts', { react: {} });
  const good = { asset_id: 'test', price: 100, change_24h_pct: null, observed_at: '2026-12-16T02:00:00Z', is_sample: false };
  assert.equal(live.decodeRealtimeQuote(good)?.price, 100);
  for (const bad of [null, { ...good, price: '100' }, { ...good, price: 0 },
    { ...good, change_24h_pct: Infinity }, { ...good, observed_at: 'bad date' }, { ...good, is_sample: true }]) {
    assert.equal(live.decodeRealtimeQuote(bad), null);
  }
});

const assets = ['crypto', 'forex', 'stock'].map((asset_class, i) => ({ id: String(i), symbol: ['BTC/USDT','EUR/USD','AAPL'][i], name: asset_class, asset_class, featured_rank: i, price_decimals: 2, latest_prices: { price: 100, change_24h_pct: 0, observed_at: new Date().toISOString() } }));
const cache = {
  assets, marks: [], signalEvents: [], flags: [], stats: [],
  signals: assets.map((a) => ({ id: a.id, asset_id: a.id, status: 'active', published_at: new Date().toISOString(), entry_price: 100, stop_loss: 90, tp1: 110, tp2: 120, tp3: 130, direction: 'buy', is_sample: false })),
  news: assets.map((a) => ({ id: a.id, title: a.name, category: a.asset_class === 'stock' ? 'Stocks' : a.asset_class, news_article_assets: [], published_at: new Date().toISOString() })),
  lessons: [{ id:'crypto', title:'Blockchain basics', body:'Crypto', url:'https://academy.binance.com', level:'starting' }, { id:'forex', title:'Pipsology', body:'Forex', url:'https://babypips.com', level:'starting' }, { id:'general', title:'Managing risk', body:'Position sizing', level:'starting' }],
  levels: [], alerts: [{ id:'crypto', asset_class:'crypto', headline:'Bitcoin moves', created_at:new Date().toISOString() }],
};
const catalogue = load('src/data/catalogue.ts', {
  '@/theme/coin-colors': load('src/theme/coin-colors.ts'), '@/lib/close-line': load('src/lib/close-line.ts'), '@/lib/entry-window': load('src/lib/entry-window.ts'), '@/lib/price-visibility': load('src/lib/price-visibility.ts'), '@/lib/copy': { copy: (k) => k }, '@/lib/fact-lines': load('src/lib/fact-lines.ts'), './market-pills': load('src/data/market-pills.ts'), './trade-result': load('src/data/trade-result.ts'), './market-scope': scope, './live': { liveQuote: () => null }, './logo-plates': { logoPlates: {} }, './logos': { logos: {} }, './prefs': { prefs: {levelId:'starting'} }, './store': { store: { get: () => cache } },
});
assert.equal(catalogue.getSignals(undefined, ['forex']).length, 1);
assert.equal(catalogue.getSignals(undefined, ['forex'])[0].pair, 'EUR/USD');
assert.equal(catalogue.getSignals(undefined, []).length, 0);
assert.equal(catalogue.getSignals().length, 3, 'global search keeps all markets');
assert.equal(catalogue.getTopMarkets(['forex']).length, 0, 'no forex price tile: only crypto shows prices');
assert.equal(catalogue.getMarketNews(['forex']).length, 1);
assert.equal(catalogue.getMarketNews().length, 3);
assert.equal(catalogue.getLessons(['forex']).length, 2, 'forex and general education only');
assert.equal(catalogue.getMarketAlert(['forex'], ['BTC/USDT']), null, 'watchlist cannot override market selections');
assert.equal(catalogue.getSignals(undefined, ['crypto']).length, 1, 'changed selections take effect immediately');
assert.equal(catalogue.getTopMarkets(['crypto'])[0].price, '100.00', 'crypto market tile includes price');
assert.equal(catalogue.getSignals(undefined, ['forex'])[0].price, undefined, 'a forex signal shows no current price');
assets[0].latest_prices.price = '1.2345';
assert.equal(catalogue.getTopMarkets(['crypto'])[0].price, '1.23', 'numeric quote strings are formatted safely');
assets[0].latest_prices.observed_at = null;
assets[0].latest_prices.fetched_at = new Date().toISOString();
assert.equal(catalogue.getTopMarkets(['crypto'])[0].price, '\u2014', 'cache receipt cannot make an unverified price visible');
assets[0].latest_prices = null;
assert.equal(catalogue.getTopMarkets(['crypto'])[0].price, '\u2014', 'missing quotes are not invented');
assets[0].latest_prices = { price: 103, observed_at: new Date(Date.now() - 2 * 60_000).toISOString() };
cache.signals[0].entry_reached_at = new Date(Date.now() - 60 * 60_000).toISOString();
cache.marks = [{ signal_id: '0', price: 98, observed_at: new Date(Date.now() - 45 * 60_000).toISOString() }];
const marked = catalogue.getSignals(undefined, ['crypto'])[0];
assert.equal(marked.price, '103.00');
assert.equal(marked.resultTone, 'negative', 'the result uses the historical mark rather than the current quote');
assert.notEqual(marked.asOf, marked.priceAsOf, 'the displayed quote and result keep distinct observation times');
assert.equal(marked.asOf, catalogue.observationLabel(cache.marks[0].observed_at));
assert.equal(marked.priceAsOf, catalogue.observationLabel(assets[0].latest_prices.observed_at));
console.log('Market personalization checks passed');
