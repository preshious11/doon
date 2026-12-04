// Proves a backup (from backup.js) can be restored: loads every public table into doon_test and compares row counts with the manifest.
//   node supabase/dev/restore-check.js <dump folder>
// Only ever writes to doon_test (refuses any other database name).
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
function env(n) {
  if (process.env[n]) return process.env[n];
  const f = path.join(__dirname, '..', '..', '.env.local');
  const l = fs.readFileSync(f, 'utf8').split(/\r?\n/).find((x) => x.startsWith(n + '='));
  return l ? l.slice(n.length + 1).trim() : undefined;
}
(async () => {
  const dir = process.argv[2];
  if (!dir) throw new Error('give the dump folder');
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'MANIFEST.json'), 'utf8'));
  const c = new Client({ host: env('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com', port: 5432, user: env('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd', password: env('SUPABASE_DB_PASSWORD'), database: 'doon_test', ssl: { rejectUnauthorized: false } });
  await c.connect();
  const who = (await c.query('select current_database() d')).rows[0].d;
  if (who !== 'doon_test') throw new Error('refusing: not doon_test');
  await c.query("set session_replication_role = replica"); // load rows as they were, without firing triggers
  const report = []; let ok = 0, bad = 0;
  // Empty every table once, up front. (Truncating one table at a time with CASCADE would wipe tables that were already loaded.)
  const all = Object.keys(manifest.tables).filter((n) => n.startsWith('public.'));
  const existing = (await c.query("select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE'")).rows.map((r) => r.table_name);
  await c.query(`truncate ${all.filter((n) => existing.includes(n.split('.')[1])).map((n) => `"public"."${n.split('.')[1]}"`).join(', ')} cascade`);
  for (const [name, expected] of Object.entries(manifest.tables)) {
    const [schema, table] = name.split('.');
    if (schema !== 'public') continue;
    const exists = (await c.query('select 1 from information_schema.tables where table_schema=$1 and table_name=$2', [schema, table])).rowCount;
    if (!exists) { report.push({ name, expected, restored: null, note: 'table not in doon_test' }); bad += 1; continue; }
    const generated = (await c.query("select column_name from information_schema.columns where table_schema=$1 and table_name=$2 and (is_generated='ALWAYS' or identity_generation='ALWAYS')", [schema, table])).rows.map((r) => r.column_name);
    const cols = (await c.query('select column_name from information_schema.columns where table_schema=$1 and table_name=$2 and not (is_generated=$3) and identity_generation is distinct from $4 order by ordinal_position', [schema, table, 'ALWAYS', 'ALWAYS'])).rows.map((r) => `"${r.column_name}"`).join(',');
    try {
      await c.query('begin');
      const lines = fs.readFileSync(path.join(dir, 'data', `${name}.ndjson`), 'utf8').split('\n').filter(Boolean);
      // Only the columns that are in the dump: a column added to the table after the dump was taken keeps its default.
      const present = lines.length ? new Set(Object.keys(JSON.parse(lines[0]))) : new Set();
      const useCols = cols.split(',').filter((x) => present.has(x.replace(/"/g, ''))).join(',') || cols;
      for (let i = 0; i < lines.length; i += 2000) {
        const chunk = '[' + lines.slice(i, i + 2000).join(',') + ']';
        await c.query(`insert into "${schema}"."${table}" (${useCols}) select ${useCols} from jsonb_populate_recordset(null::"${schema}"."${table}", $1::jsonb)`, [chunk]);
      }
      const n = Number((await c.query(`select count(*) n from "${schema}"."${table}"`)).rows[0].n);
      await c.query('commit');
      report.push({ name, expected, restored: n, match: n === expected });
      if (n === expected) ok += 1; else bad += 1;
    } catch (e) { await c.query('rollback').catch(() => undefined); report.push({ name, expected, restored: null, note: e.message.slice(0, 100) }); bad += 1; }
  }
  // The real proof: count every table again once everything is loaded.
  for (const r of report) {
    if (r.restored === null) continue;
    const [sch, tbl] = r.name.split('.');
    r.final = Number((await c.query(`select count(*) n from "${sch}"."${tbl}"`)).rows[0].n);
    r.match = r.final === r.expected;
  }
  ok = report.filter((r) => r.match).length; bad = report.length - ok;
  // The restored copy holds real people's data: remove it from the test database straight away.
  try { report.push({ name: 'anonymized', expected: 0, restored: 0, match: true, detail: await require('./anonymize-test-db').anonymize(c) }); } catch (e) { console.error('anonymizing failed:', e.message); process.exitCode = 1; }
  fs.writeFileSync(path.join(dir, 'RESTORE_CHECK.json'), JSON.stringify(report, null, 1));
  console.log(JSON.stringify({ tables_ok: ok, tables_not_ok: bad, problems: report.filter((r) => !r.match) }, null, 1));
  await c.end();
})().catch((e) => { console.error('RESTORE CHECK FAILED:', e.message); process.exit(1); });
