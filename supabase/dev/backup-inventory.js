const { demand } = require('../../scripts/release/contract.cjs');

const schemas = ['public', 'auth', 'supabase_migrations'];
const slimTables = new Set(['public.candles', 'public.provider_calls', 'public.ingest_requests', 'public.rule_runs']);
const tableKey = ({ schema, name }) => schema + '.' + name;

function archiveInventory(manifest) {
  demand(manifest?.format === 1 && Array.isArray(manifest.counts) && manifest.counts.length > 0, 'backup_manifest_invalid');
  const mode = manifest.mode ?? 'full';
  const excluded = manifest.excludedData ?? [];
  demand(['slim', 'full'].includes(mode) && Array.isArray(excluded) &&
    (mode === 'slim' || excluded.length === 0) && new Set(excluded).size === excluded.length &&
    excluded.every(key => slimTables.has(key)), 'backup_manifest_invalid');
  const data = new Set();
  for (const row of manifest.counts) {
    demand(schemas.includes(row?.schema) && typeof row.name === 'string' && /^[a-z_][a-z0-9_]*$/.test(row.name) &&
      typeof row.count === 'string' && /^\d+$/.test(row.count), 'backup_manifest_invalid');
    const key = tableKey(row);
    demand(!data.has(key), 'backup_manifest_duplicate');
    demand(!excluded.includes(key) && (mode !== 'slim' || !slimTables.has(key)), 'backup_manifest_invalid');
    data.add(key);
  }
  return { data, tables: new Set([...data, ...excluded]), excluded, mode };
}

function sameTables(expected, actual) {
  return expected.size === actual.size && [...actual].every(key => expected.has(key));
}

module.exports = { archiveInventory, sameTables, slimTables, tableKey };
