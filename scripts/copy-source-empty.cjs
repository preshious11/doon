// Empty states that say why there is nothing to show: a market that is closed, and a market that has no signals. You asked for these.
// "old" is empty because there was no wording for these cases before: every empty state used the same text.
module.exports = [
  { key: 'closed.title.stocks', screen: 'Signals and Home: empty', file: 'src/app/(tabs)/signals.tsx', old: '', text: 'The stock market is closed', max: 40 },
  { key: 'closed.title.forex', screen: 'Signals and Home: empty', file: 'src/app/(tabs)/signals.tsx', old: '', text: 'The forex market is closed', max: 40 },
  { key: 'closed.title.indices', screen: 'Signals and Home: empty', file: 'src/app/(tabs)/signals.tsx', old: '', text: 'Index markets are closed', max: 40 },
  { key: 'closed.title.commodities', screen: 'Signals and Home: empty', file: 'src/app/(tabs)/signals.tsx', old: '', text: 'Commodity markets are closed', max: 40 },
  { key: 'closed.title.several', screen: 'Signals and Home: empty', file: 'src/app/(tabs)/signals.tsx', old: '', text: 'Your markets are closed', max: 40 },
  { key: 'closed.body', screen: 'Signals and Home: empty', file: 'src/app/(tabs)/signals.tsx', old: '', text: 'New signals appear when trading opens.', max: 90 },
  { key: 'signals.empty.market.title', screen: 'Signals: empty', file: 'src/app/(tabs)/signals.tsx', old: '', text: 'No {market} signals right now', max: 40 },
  { key: 'signals.empty.market.body', screen: 'Signals: empty', file: 'src/app/(tabs)/signals.tsx', old: '', text: 'New signals appear here as soon as they are live.', max: 90 },
  { key: 'market.noun.crypto', screen: 'Signals: empty', file: 'src/app/(tabs)/signals.tsx', old: '', text: 'crypto', max: 20 },
  { key: 'market.noun.forex', screen: 'Signals: empty', file: 'src/app/(tabs)/signals.tsx', old: '', text: 'forex', max: 20 },
  { key: 'market.noun.stocks', screen: 'Signals: empty', file: 'src/app/(tabs)/signals.tsx', old: '', text: 'stock', max: 20 },
  { key: 'market.noun.indices', screen: 'Signals: empty', file: 'src/app/(tabs)/signals.tsx', old: '', text: 'index', max: 20 },
  { key: 'market.noun.commodities', screen: 'Signals: empty', file: 'src/app/(tabs)/signals.tsx', old: '', text: 'commodity', max: 20 },
];
