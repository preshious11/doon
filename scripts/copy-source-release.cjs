// Release pass: new strings only. Nothing here replaces existing wording.
const row = (key, screen, file, old, text, max) => ({ key, screen, file, old, text, max });
module.exports = [
  row('journal.finalExit', 'Journal', 'src/app/journal/index.tsx', '', 'Held to the final exit', 30),
];
module.exports.push(
  row('maintenance.title', 'Maintenance', 'src/components/app-status-gate.tsx', '', 'Doon is being updated', 40),
  row('maintenance.body', 'Maintenance', 'src/components/app-status-gate.tsx', '', 'Signals are paused for a short while. Please try again later.', 120),
  row('update.title', 'Update needed', 'src/components/app-status-gate.tsx', '', 'Update needed', 40),
  row('update.body', 'Update needed', 'src/components/app-status-gate.tsx', '', 'This version of Doon is no longer supported. Install the latest version to continue.', 120),
  row('update.action', 'Update needed', 'src/components/app-status-gate.tsx', '', 'Update', 20),
);
module.exports.push(
  row('export.row', 'Profile', 'src/app/profile-details.tsx', '', 'Download my data', 30),
  row('export.failed', 'Profile', 'src/app/profile-details.tsx', '', 'Could not prepare your data. Try again in a moment.', 100),
);
module.exports.push(
  row('exit.hint', 'App', 'src/hooks/double-back-exit.ts', '', 'Tap back again to close the app', 50),
);
