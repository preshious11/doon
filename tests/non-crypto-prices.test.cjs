const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { load } = require('./helpers.cjs');

const v = load('src/lib/price-visibility.ts');
const read = (p) => fs.readFileSync(p, 'utf8');

test('only crypto shows prices and daily moves', () => {
  assert.equal(v.showsMarketPrice('crypto'), true);
  for (const c of ['forex', 'stock', 'commodity', 'index', 'etf', '', null, undefined]) assert.equal(v.showsMarketPrice(c), false, String(c));
});

test('a market alert that states a percent move for a non-crypto asset is hidden; crypto and other alerts stay', () => {
  assert.equal(v.alertStatesNonCryptoMove({ asset_class: 'forex', headline: 'EUR/USD rose 0.8% in one hour.', body: null }), true);
  assert.equal(v.alertStatesNonCryptoMove({ asset_class: 'stock', headline: 'AAPL', body: 'Down 2% today' }), true);
  assert.equal(v.alertStatesNonCryptoMove({ asset_class: 'crypto', headline: 'KAVA/USDT rose 5.0% in one hour.', body: null }), false);
  assert.equal(v.alertStatesNonCryptoMove({ asset_class: 'forex', headline: 'Rate decision at 14:00', body: 'No move yet.' }), false);
  assert.equal(v.alertStatesNonCryptoMove({ asset_class: null, headline: 'Event', body: '' }), false);
});

test('the screens read prices only through the rule: tiles, search, watchlist, asset header and signal cards', () => {
  const search = read('src/data/search.ts');
  assert.ok(search.includes('showsMarketPrice(asset.asset_class) ? formatPrice'), 'search catalogue (Search, Watchlist and the asset header read it)');
  const catalogue = read('src/data/catalogue.ts');
  assert.ok(catalogue.includes('showsMarketPrice(asset.asset_class) && includesMarket'), 'Home tiles list crypto only');
  assert.ok(catalogue.includes('price: isCrypto ? formatPrice(asset, price) : undefined'), 'signal cards show no current price outside crypto');
  assert.ok(catalogue.includes('!alertStatesNonCryptoMove(a)'), 'market alerts');
  assert.ok(read('src/data/asset.ts').includes('price: asset.price'), 'the asset header reads the catalogue price, which is empty outside crypto');
});

test('signal levels are never hidden', () => {
  const catalogue = read('src/data/catalogue.ts');
  assert.ok(/levels: SignalLevel\[\] = \[\s*\{ label: 'Entry', value: fmt\(row\.entry_price\)/.test(catalogue));
});
