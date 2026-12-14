// Read-only verification AFTER an independently controlled restore rehearsal.
// No production data loading, trigger disabling or target truncation occurs here.
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { demand, hash, safeFailure } = require('../../scripts/release/contract.cjs');
const { assertLocalServer, resolveValidationDb, verifyValidationDb, verifyFixturePrivileges, verifyMigrationOwnership } = require('./validation-db');
async function verifyRestore(client, manifest) {
  demand(manifest?.format === 1 && Array.isArray(manifest.counts) && manifest.counts.length > 0, 'backup_manifest_invalid');
  const names = new Set();
  await client.query('begin isolation level repeatable read read only');
  try {
    for (const item of manifest.counts) {
      demand(['public','auth','supabase_migrations'].includes(item.schema) && /^[a-z_][a-z0-9_]*$/.test(item.name)
        && /^\d+$/.test(item.count), 'backup_manifest_invalid');
      const key = item.schema + '.' + item.name;
      demand(!names.has(key), 'backup_manifest_duplicate'); names.add(key);
      const { rows: [row] } = await client.query('select count(*)::text as count from "' + item.schema + '"."' + item.name + '"');
      demand(row?.count === item.count, 'restore_count_mismatch');
    }
    const { rows: actual } = await client.query(`select n.nspname as schema,c.relname as name from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname in ('public','auth','supabase_migrations') and c.relkind='r'`);
    demand(actual.length === names.size && actual.every(t => names.has(t.schema + '.' + t.name)), 'restore_inventory_mismatch');
    await client.query('commit');
    return { status: 'passed', tables: names.size, coverage: 'row-counts-only' };
  } catch (e) { await client.query('rollback').catch(() => {}); throw e; }
}
async function main(env = process.env) {
  let client;
  try {
    demand(process.argv.length === 3, 'restore_manifest_required');
    const source = fs.readFileSync(process.argv[2], 'utf8');
    demand(env.DOON_RESTORE_MANIFEST_SHA256 === hash(source), 'independent_restore_manifest_required');
    const manifest = JSON.parse(source);
    demand(hash(fs.readFileSync(path.join(path.dirname(process.argv[2]), 'database.dump'))) === manifest.archiveSha256, 'backup_archive_mismatch');
    const config = resolveValidationDb(env);
    demand(config.fixture.database === 'doon_test', 'restore_requires_doon_test');
    await assertLocalServer(config.fixture.host);
    client = new Client(config.fixture); await client.connect();
    await verifyValidationDb(client, config.fixture, config);
    await verifyFixturePrivileges(client, config); await verifyMigrationOwnership(client, config);
    console.log(JSON.stringify(await verifyRestore(client, manifest)));
  } catch (e) { console.error(JSON.stringify({ status: 'failed', code: safeFailure(e) })); process.exitCode = 1; }
  finally { if (client) await client.end().catch(() => { process.exitCode = 1; }); }
}
if (require.main === module) void main();
module.exports = { verifyRestore, main };
