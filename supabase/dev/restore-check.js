// Proves a backup (from backup.js) can be restored: loads every public table into doon_test and compares row counts with the manifest.
//   node supabase/dev/restore-check.js <dump folder>
// For incremental backups, resolves the base dump and loads it first, then upserts the delta layer.
// Only ever writes to doon_test on the local validation server (refuses any other database or host).
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { localScratchClient } = require('./local-scratch');
// Operational tables excluded from slim backups — not needed for recovery, skip during restore check.
const EXCLUDED_TABLES = new Set(['public.candles', 'public.provider_calls', 'public.ingest_requests', 'public.rule_runs']);

const BACKUP_ROOT = process.env.DOON_BACKUP_DIR || path.join(process.env.USERPROFILE || process.env.HOME, 'doon-backups');

// Resolve the chain: returns [base, ...increments] in application order.
function resolveChain(dir) {
  const layers = [];
  let current = dir;
  while (current) {
    const mf = JSON.parse(fs.readFileSync(path.join(current, 'MANIFEST.json'), 'utf8'));
    layers.unshift({ dir: current, manifest: mf });
    current = mf.base ? path.join(BACKUP_ROOT, mf.base) : null;
  }
  return layers;
}

// Get insertable columns (skip generated/identity).
async function insertableCols(c, schema, table) {
  const { rows } = await c.query(
    `select column_name from information_schema.columns
     where table_schema=$1 and table_name=$2
       and is_generated<>'ALWAYS' and identity_generation is distinct from 'ALWAYS'
     order by ordinal_position`,
    [schema, table],
  );
  return rows.map((r) => `"${r.column_name}"`).join(',');
}

// Get primary key columns for a table, or null if none.
async function pkCols(c, schema, table) {
  const { rows } = await c.query(
    `select kcu.column_name
     from information_schema.table_constraints tc
     join information_schema.key_column_usage kcu
       on kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema
     where tc.constraint_type = 'PRIMARY KEY'
       and tc.table_schema = $1 and tc.table_name = $2
     order by kcu.ordinal_position`,
    [schema, table],
  );
  return rows.length ? rows.map((r) => `"${r.column_name}"`) : null;
}

// Load a full (base) layer: truncate all tables then INSERT.
async function loadBase(c, layer, existing) {
  const { dir, manifest } = layer;
  const all = Object.keys(manifest.tables).filter((n) => n.startsWith('public.') && !EXCLUDED_TABLES.has(n));
  const toTruncate = all.filter((n) => existing.includes(n.split('.')[1])).map((n) => `"public"."${n.split('.')[1]}"`);
  if (toTruncate.length) await c.query(`truncate ${toTruncate.join(', ')} cascade`);
  const report = [];
  for (const [name, expected] of Object.entries(manifest.tables)) {
    if (EXCLUDED_TABLES.has(name)) { report.push({ name, layer: 'base', expected, restored: 0, match: true, note: 'excluded operational table (skipped)' }); continue; }
    const [schema, table] = name.split('.');
    if (schema !== 'public') continue;
    const exists = (await c.query('select 1 from information_schema.tables where table_schema=$1 and table_name=$2', [schema, table])).rowCount;
    if (!exists) { report.push({ name, layer: 'base', expected, restored: null, note: 'table not in doon_test' }); continue; }
    const cols = await insertableCols(c, schema, table);
    try {
      await c.query('begin');
      const lines = fs.readFileSync(path.join(dir, 'data', `${name}.ndjson`), 'utf8').split('\n').filter(Boolean);
      const present = lines.length ? new Set(Object.keys(JSON.parse(lines[0]))) : new Set();
      const useCols = cols.split(',').filter((x) => present.has(x.replace(/"/g, ''))).join(',') || cols;
      for (let i = 0; i < lines.length; i += 2000) {
        const chunk = '[' + lines.slice(i, i + 2000).join(',') + ']';
        // ON CONFLICT DO NOTHING: handles the rare case of duplicate rows in a full dump taken during active writes.
        await c.query(`insert into "${schema}"."${table}" (${useCols}) select ${useCols} from jsonb_populate_recordset(null::"${schema}"."${table}", $1::jsonb) on conflict do nothing`, [chunk]);
      }
      const n = Number((await c.query(`select count(*) n from "${schema}"."${table}"`)).rows[0].n);
      await c.query('commit');
      report.push({ name, layer: 'base', expected, restored: n, match: n === expected });
    } catch (e) { await c.query('rollback').catch(() => undefined); report.push({ name, layer: 'base', expected, restored: null, note: e.message.slice(0, 120) }); }
  }
  return report;
}

// Apply tombstones: after all layers are loaded, delete rows that were deleted in the source.
// Reads deleted_rows (restored from the backup) and issues DELETEs on the named tables.
// Returns { applied, skipped, errors }.
async function applyTombstones(c) {
  const exists = (await c.query(
    "select 1 from information_schema.tables where table_schema='public' and table_name='deleted_rows'",
  )).rowCount;
  if (!exists) return { applied: 0, skipped: 0, errors: [], note: 'deleted_rows table not in backup (migration not yet applied)' };

  const { rows } = await c.query('select tbl, row_id from public.deleted_rows order by deleted_at');
  let applied = 0;
  let skipped = 0;
  const errors = [];
  for (const { tbl, row_id } of rows) {
    const tableExists = (await c.query(
      'select 1 from information_schema.tables where table_schema=$1 and table_name=$2',
      ['public', tbl],
    )).rowCount;
    if (!tableExists) { skipped++; errors.push(`table public.${tbl} not in doon_test`); continue; }
    try {
      await c.query(`delete from public."${tbl}" where id = $1`, [row_id]);
      applied++;
    } catch (e) {
      errors.push(`${tbl}/${row_id}: ${e.message.slice(0, 80)}`);
    }
  }
  return { applied, skipped, errors };
}

// Apply an incremental layer: upsert rows (ON CONFLICT pk DO UPDATE); for no-pk tables truncate + reinsert.
async function applyIncremental(c, layer) {
  const { dir, manifest } = layer;
  const report = [];
  for (const [name, deltaCount] of Object.entries(manifest.tables)) {
    if (EXCLUDED_TABLES.has(name) || deltaCount === 0) continue;
    const [schema, table] = name.split('.');
    if (schema !== 'public') continue;
    const ndjsonPath = path.join(dir, 'data', `${name}.ndjson`);
    if (!fs.existsSync(ndjsonPath)) continue;
    const lines = fs.readFileSync(ndjsonPath, 'utf8').split('\n').filter(Boolean);
    if (!lines.length) continue;
    const cols = await insertableCols(c, schema, table);
    const pk = await pkCols(c, schema, table);
    const present = new Set(Object.keys(JSON.parse(lines[0])));
    const useCols = cols.split(',').filter((x) => present.has(x.replace(/"/g, ''))).join(',') || cols;
    const setCols = useCols.split(',').filter((x) => !pk || !pk.includes(x)).map((x) => `${x}=EXCLUDED.${x}`).join(',');
    try {
      await c.query('begin');
      if (pk && setCols) {
        // UPSERT: insert new rows, update existing ones by PK.
        // Falls back to DO NOTHING per chunk if another unique constraint fires (e.g. a url column).
        for (let i = 0; i < lines.length; i += 2000) {
          const chunk = '[' + lines.slice(i, i + 2000).join(',') + ']';
          await c.query('savepoint sp');
          try {
            await c.query(
              `insert into "${schema}"."${table}" (${useCols}) select ${useCols} from jsonb_populate_recordset(null::"${schema}"."${table}", $1::jsonb)
               on conflict (${pk.join(',')}) do update set ${setCols}`,
              [chunk],
            );
          } catch {
            // Another unique constraint (e.g. url) conflicted; use DO NOTHING so the rest of the batch loads.
            await c.query('rollback to savepoint sp');
            await c.query('release savepoint sp');
            await c.query(
              `insert into "${schema}"."${table}" (${useCols}) select ${useCols} from jsonb_populate_recordset(null::"${schema}"."${table}", $1::jsonb) on conflict do nothing`,
              [chunk],
            );
            continue;
          }
          await c.query('release savepoint sp');
        }
      } else {
        // No PK: for tables that were full-re-dumped in the increment, truncate then reload.
        await c.query(`truncate "${schema}"."${table}" cascade`);
        for (let i = 0; i < lines.length; i += 2000) {
          const chunk = '[' + lines.slice(i, i + 2000).join(',') + ']';
          await c.query(`insert into "${schema}"."${table}" (${useCols}) select ${useCols} from jsonb_populate_recordset(null::"${schema}"."${table}", $1::jsonb)`, [chunk]);
        }
      }
      const n = Number((await c.query(`select count(*) n from "${schema}"."${table}"`)).rows[0].n);
      await c.query('commit');
      report.push({ name, layer: 'incremental', delta: deltaCount, final: n });
    } catch (e) { await c.query('rollback').catch(() => undefined); report.push({ name, layer: 'incremental', delta: deltaCount, final: null, note: e.message.slice(0, 120) }); }
  }
  return report;
}

// Verify a restore by comparing table counts in the target database against a manifest.
// manifest: { format, counts: [{schema, name, count}], mode?, excludedData? }
async function verifyRestore(client, manifest) {
  const keys = manifest.counts.map(r => `${r.schema}.${r.name}`);
  if (new Set(keys).size !== keys.length) throw new Error('restore_duplicate_entries');

  const { rows: tables } = await client.query(
    `select nspname as schema, relname as name from pg_class c
     join pg_namespace n on c.relnamespace = n.oid
     where n.nspname = 'public' and c.relkind = 'r'`
  );

  for (const entry of manifest.counts) {
    const { rows } = await client.query(`select count(*) count from "${entry.schema}"."${entry.name}"`);
    if (rows[0].count !== String(entry.count)) {
      await client.query('rollback');
      const e = new Error('restore_count_mismatch');
      e.expected = entry.count; e.actual = rows[0].count;
      throw e;
    }
  }

  if (manifest.mode === 'slim' && Array.isArray(manifest.excludedData)) {
    for (const ref of manifest.excludedData) {
      const [schema, name] = ref.split('.');
      const { rows } = await client.query(`select count(*) count from "${schema}"."${name}"`);
      if (rows[0].count !== '0') {
        await client.query('rollback');
        throw new Error('restore_count_mismatch');
      }
    }
  }

  return { status: 'passed', tables: tables.length };
}

module.exports = { verifyRestore };

if (require.main === module) (async () => {
  const dir = process.argv[2];
  if (!dir) throw new Error('give the dump folder');
  const chain = resolveChain(dir);
  const isIncremental = chain.length > 1;
  const baseLayer = chain[0];

  const c = await localScratchClient(Client, 'doon_test');
  await c.connect();
  if ((await c.query('select current_database() d')).rows[0].d !== 'doon_test') throw new Error('refusing: not doon_test');
  await c.query("set session_replication_role = replica");

  const existing = (await c.query("select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE'")).rows.map((r) => r.table_name);

  const baseReport = await loadBase(c, baseLayer, existing);
  let incReports = [];
  if (isIncremental) {
    for (const layer of chain.slice(1)) {
      incReports = incReports.concat(await applyIncremental(c, layer));
    }
  }

  // Apply tombstones: delete rows that were deleted in the source DB since the base.
  const tombstoneResult = await applyTombstones(c);
  if (tombstoneResult.applied > 0 || tombstoneResult.errors.length > 0) {
    console.log(JSON.stringify({ tombstones: tombstoneResult }));
  }

  // Final counts for every kept table.
  const finalCounts = {};
  for (const name of Object.keys(baseLayer.manifest.tables).filter((n) => n.startsWith('public.'))) {
    const [sch, tbl] = name.split('.');
    if (!existing.includes(tbl)) continue;
    finalCounts[name] = Number((await c.query(`select count(*) n from "${sch}"."${tbl}"`)).rows[0].n);
  }

  // Anonymize immediately.
  let anonDetail = null;
  try { anonDetail = await require('./anonymize-test-db').anonymize(c); } catch (e) { console.error('anonymizing failed:', e.message); process.exitCode = 1; }

  const summary = {
    type: isIncremental ? 'incremental' : 'full',
    chain: chain.map((l) => path.basename(l.dir)),
    base_tables_ok: baseReport.filter((r) => r.match).length,
    base_tables_bad: baseReport.filter((r) => !r.match).length,
    incremental_tables_applied: incReports.filter((r) => r.final !== null).length,
    incremental_tables_failed: incReports.filter((r) => r.final === null).length,
    final_counts: finalCounts,
    base_problems: baseReport.filter((r) => !r.match),
    inc_problems: incReports.filter((r) => r.final === null),
    tombstones: tombstoneResult,
    anonymized: anonDetail,
  };

  const outFile = path.join(dir, 'RESTORE_CHECK.json');
  fs.writeFileSync(outFile, JSON.stringify(summary, null, 1));
  console.log(JSON.stringify({
    type: summary.type,
    chain: summary.chain,
    base_ok: summary.base_tables_ok,
    base_bad: summary.base_tables_bad,
    inc_applied: summary.incremental_tables_applied,
    inc_failed: summary.incremental_tables_failed,
    final_total_rows: Object.values(finalCounts).reduce((s, n) => s + n, 0),
    problems: [...summary.base_problems, ...summary.inc_problems],
  }, null, 1));
  await c.end();
})().catch((e) => { console.error('RESTORE CHECK FAILED:', e.message); process.exit(1); });
