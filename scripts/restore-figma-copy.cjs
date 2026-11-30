// One-off: puts the wording on the Figma board back into the base copy source.
// For every entry whose original text (old) differs from its text, text becomes old again. A few entries whose original was not the
// Figma wording are set to the Figma wording directly (FIGMA below).
const fs = require('node:fs');
const file = 'scripts/copy-source.cjs';
const rows = require('./copy-source.cjs');
const decode = (s) => s.split('&apos;').join("'").split('&#39;').join("'").split('&quot;').join('"').split('&gt;').join('>');

// Figma wording where the original text in the source was not the board's.
const FIGMA = {
  'signals.empty.action': 'Show all markets',
  'stats.empty.title': 'No closed signals yet',
  'stats.empty.body': 'Your signal record appears here after the first signals close with a target hit or a stop out.',
  'notifications.signals.label': 'New signals',
  'notifications.signals.caption': 'When a vetted setup is published',
};

let source = fs.readFileSync(file, 'utf8');
let changed = 0;
for (const r of rows) {
  const target = FIGMA[r.key] ?? (r.old && r.old !== r.text ? decode(r.old) : null);
  if (target === null || target === decode(r.text)) continue;
  const line = new RegExp("(\\{ key: '" + r.key.split('.').join('\\.') + "'[^\\n]*?text: )(?:'(?:[^'\\\\]|\\\\.)*'|\"(?:[^\"\\\\]|\\\\.)*\")(,)");
  if (!line.test(source)) throw new Error('not found: ' + r.key);
  source = source.replace(line, (_, a, b) => a + JSON.stringify(target) + b);
  changed += 1;
}
fs.writeFileSync(file, source);
console.log('restored', changed);
