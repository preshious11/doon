// Writes a migration that upserts one batch of copy into app_copy.
//   node scripts/copy-migration.cjs scripts/copy-source-legal.cjs supabase/migrations/20261128001700_x.sql-fragment
// Prints the SQL to stdout (so a migration can include it) when no output file is given.
const fs = require('node:fs');
const path = require('node:path');
const rows = require(path.resolve(process.argv[2]));
const q = (s) => `'${s.replace(/'/g, "''")}'`;
const sql = `insert into app_copy (key, locale, text, version, max_len) values
${rows.map((r) => `  (${q(r.key)}, 'en', ${q(r.text)}, 1, ${r.max})`).join(',\n')}
on conflict (key, locale) do update set text = excluded.text, max_len = excluded.max_len, version = app_copy.version + 1, updated_at = now();
`;
if (process.argv[3]) fs.appendFileSync(process.argv[3], '\n' + sql);
else process.stdout.write(sql);
