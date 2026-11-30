// "No signals today, and why": the lines under an empty state on Home and Signals. Plain, short, and never an internal name.
const row = (key, text, max) => ({ key, screen: 'Home and Signals: empty state', file: 'src/components/quiet-summary.tsx', old: '', text, max });
module.exports = [
  row('quiet.checked', 'In the last 24 hours we checked {assets} on {timeframes}.', 90),
  row('quiet.assets', '{n} assets', 20),
  row('quiet.assets.one', '{n} asset', 20),
  row('quiet.frames', '{n} timeframes', 20),
  row('quiet.frames.one', '{n} timeframe', 20),
  row('quiet.none', 'The rules found no setups.', 60),
  row('quiet.found', 'The rules found {found} setups. {down} were turned down.', 90),
  row('quiet.found.reason', 'The rules found {found} setups. {down} were turned down, mostly because {reason}.', 140),
  row('quiet.next', 'The next check is at {time}.', 50),
  row('quiet.reason.too_close', 'they were too close to another open idea', 70),
  row('quiet.reason.recent', 'the asset had a signal a short while ago', 70),
  row('quiet.reason.limit', 'the limit of new signals was reached', 70),
  row('quiet.reason.late', 'they were found too late to use', 70),
  row('quiet.reason.closed', 'the market was closed', 70),
  row('quiet.reason.quality', 'they did not pass the quality checks', 70),
];
