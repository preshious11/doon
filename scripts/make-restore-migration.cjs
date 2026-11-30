// One-off: writes the migration that puts the Figma wording back in app_copy, and its rollback (the wording it replaces).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execSync } = require('node:child_process');

const now = require('./copy-source.cjs');
const tmp = path.join(os.tmpdir(), 'copy-source-before.cjs');
fs.writeFileSync(tmp, execSync('git show HEAD:scripts/copy-source.cjs', { encoding: 'utf8', maxBuffer: 1e7 }));
const before = require(tmp);
const beforeByKey = new Map(before.map((r) => [r.key, r]));

// Keys that a later batch sets (legal, profile, setup, explain) are not touched here: those batches win when the copy is built.
const later = new Set();
for (const f of fs.readdirSync(__dirname).filter((n) => /^copy-source-.+\.cjs$/.test(n))) for (const r of require('./' + f)) later.add(r.key);

const changed = now.filter((r) => !later.has(r.key) && beforeByKey.has(r.key) && (beforeByKey.get(r.key).text !== r.text || beforeByKey.get(r.key).max !== r.max));
const q = (s) => `'${s.replace(/'/g, "''")}'`;
const upsert = (rows) => `insert into app_copy (key, locale, text, version, max_len) values
${rows.map((r) => `  (${q(r.key)}, 'en', ${q(r.text)}, 1, ${r.max})`).join(',\n')}
on conflict (key, locale) do update set text = excluded.text, max_len = excluded.max_len, version = app_copy.version + 1, updated_at = now();
`;
const version = '20261128002500';
fs.writeFileSync(
  `supabase/migrations/${version}_restore_figma_copy.sql`,
  `-- The wording on the Figma board is the app's wording. This puts it back wherever it had been reworded.\n-- Only app_copy rows change; no signal, outcome or Stats data is touched.\n${upsert(changed)}`,
);
fs.writeFileSync(
  `supabase/rollbacks/${version}_restore_figma_copy.down.sql`,
  `-- Rolls back ${version}_restore_figma_copy.sql by putting the reworded text back.\n${upsert(changed.map((r) => beforeByKey.get(r.key)))}delete from supabase_migrations.schema_migrations where version = '${version}';\n`,
);
console.log('rows', changed.length);
