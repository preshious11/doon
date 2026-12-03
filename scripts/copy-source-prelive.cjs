// Fix pass B2 and B5: how a signal that reached a target and then stopped is described, and the short risk lines placed before the user acts.
const row = (key, screen, file, old, text, max) => ({ key, screen, file, old, text, max });
module.exports = [
  row('closed.line.stopped_after_target', 'Closed signal', 'src/lib/close-line.ts', 'Closed at target {n}. Result: {result}.',
    'Reached target {n}, then came back to the stop. Counted as {result}; held to the stop it was {held}.', 140),
  row('closed.line.expired_after_target', 'Closed signal', 'src/lib/close-line.ts', 'Expired before reaching its stop or a target. Result: {result}.',
    'Reached target {n}, then the time ran out. Counted as {result}.', 100),
  row('risk.signal', 'Signal detail', 'src/app/signal/[id].tsx', '',
    'Trading can lose money. Signals are information, not advice. Check the levels with your broker before you act.', 140),
  row('risk.size', 'Position size', 'src/app/position-size-sheet.tsx', '',
    'This is an example, not advice. You can lose the amount you risk.', 90),
];
