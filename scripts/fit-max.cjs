// One-off: every string must fit its max_len. Where the Figma wording is longer than the old limit, the limit is raised to fit it.
const fs = require('node:fs');
const file = 'scripts/copy-source.cjs';
const rows = require('./copy-source.cjs');
let source = fs.readFileSync(file, 'utf8');
let n = 0;
for (const r of rows) {
  if (r.text.length <= r.max) continue;
  const max = Math.ceil((r.text.length + 5) / 10) * 10;
  const line = new RegExp("(\\{ key: '" + r.key.split('.').join('\\.') + "'[^\\n]*?max: )\\d+");
  source = source.replace(line, (_, a) => a + max);
  n += 1;
  console.log(r.key, r.text.length, r.max, '->', max);
}
fs.writeFileSync(file, source);
console.log('raised', n);
