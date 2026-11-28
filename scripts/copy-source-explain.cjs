// Copy for "Why this signal" (the measured facts) and the plain result line of a closed signal. Same shape as copy-source.cjs.
// Every line states a measured value in plain words, with no interpretation.
const detail = 'src/app/signal/[id].tsx';
module.exports = [
  { key: 'facts.rule.ema_cross.buy', screen: 'Signal detail', file: detail, old: '', text: 'Rule: EMA 20 crossed above EMA 50 on the {timeframe} chart.', max: 100 },
  { key: 'facts.rule.ema_cross.sell', screen: 'Signal detail', file: detail, old: '', text: 'Rule: EMA 20 crossed below EMA 50 on the {timeframe} chart.', max: 100 },
  { key: 'facts.rule.breakout.buy', screen: 'Signal detail', file: detail, old: '', text: 'Rule: the {timeframe} candle closed above the highest high of the previous 20 candles.', max: 110 },
  { key: 'facts.rule.breakout.sell', screen: 'Signal detail', file: detail, old: '', text: 'Rule: the {timeframe} candle closed below the lowest low of the previous 20 candles.', max: 110 },
  { key: 'facts.measured.ema', screen: 'Signal detail', file: detail, old: '', text: 'On the last closed candle, EMA 20 was {ema20} and EMA 50 was {ema50}.', max: 110 },
  { key: 'facts.measured.breakout.buy', screen: 'Signal detail', file: detail, old: '', text: 'The close was {close}. The highest high of the previous 20 candles was {level}.', max: 110 },
  { key: 'facts.measured.breakout.sell', screen: 'Signal detail', file: detail, old: '', text: 'The close was {close}. The lowest low of the previous 20 candles was {level}.', max: 110 },
  { key: 'facts.trend', screen: 'Signal detail', file: detail, old: '', text: 'The close was {vs} EMA 50, and EMA 50 was {slope}.', max: 90 },
  { key: 'facts.levels.entryStop', screen: 'Signal detail', file: detail, old: '', text: 'Entry {entry}. Stop {stop}.', max: 70 },
  { key: 'facts.levels.targets', screen: 'Signal detail', file: detail, old: '', text: 'Targets {tp1}, {tp2} and {tp3}.', max: 70 },
  { key: 'facts.distance', screen: 'Signal detail', file: detail, old: '', text: 'The stop is {distance} from the entry. Targets are 1, 2 and 3 times that distance.', max: 110 },
  { key: 'facts.atr', screen: 'Signal detail', file: detail, old: '', text: 'ATR(14), the typical candle size, was {atr}.', max: 80 },
  { key: 'facts.caption.pending', screen: 'Signal detail', file: detail, old: '', text: 'The written explanation is still being prepared.', max: 80 },
  { key: 'closed.line.target', screen: 'Signal detail', file: detail, old: 'The signal closed with a result of {result}, where 1R is the distance from entry to the stop loss.', text: 'Closed at target {n}. Result: {result}.', max: 70 },
  { key: 'closed.line.stopped', screen: 'Signal detail', file: detail, old: 'Price reached the stop loss and the signal closed with a result of {result}.', text: 'Stopped out. Result: {result}.', max: 70 },
  { key: 'closed.line.expired', screen: 'Signal detail', file: detail, old: 'The signal ran out of time before reaching a target or its stop.', text: 'Expired before reaching its stop or a target. Result: {result}.', max: 90 },
];
