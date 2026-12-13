// Scheduled local archive verification. No database connection or secret is needed.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { SHA, HASH, demand, safeFailure } = require('../../scripts/release/contract.cjs');
const { archiveHash } = require('./backup');

async function checkBackups(root, environment, now = Date.now(), inspectArchive = file => {
  const result = spawnSync('pg_restore', ['--file', process.platform === 'win32' ? 'NUL' : '/dev/null', file],
    { shell: false, stdio: 'ignore', timeout: 300000 });
  return !result.error && result.status === 0;
}) {
  demand(typeof root === 'string' && path.isAbsolute(root) && ['staging', 'production'].includes(environment), 'backup_monitor_configuration_required');
  const names = fs.readdirSync(root).filter(name => /^doon-backup-\d{8}T\d{6}Z\.private$/.test(name)).sort();
  demand(names.length > 0, 'backup_missing');
  const directory = path.join(root, names.at(-1));
  demand(fs.lstatSync(directory).isDirectory(), 'backup_directory_invalid');
  const manifestFile = path.join(directory, 'manifest.json');
  const archive = path.join(directory, 'database.dump');
  demand(fs.existsSync(manifestFile) && fs.lstatSync(manifestFile).isFile(), 'backup_manifest_missing');
  demand(fs.statSync(manifestFile).size <= 1024 * 1024, 'backup_manifest_invalid');
  const m = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  demand(m?.format === 1 && m.environment === environment && SHA.test(m.sourceSha || '') && HASH.test(m.archiveSha256 || '')
    && m.includesVault === false && Number.isSafeInteger(m.archiveBytes) && m.archiveBytes > 0
    && Array.isArray(m.counts) && m.counts.length > 0, 'backup_manifest_invalid');
  const tables = new Set();
  for (const row of m.counts) {
    demand(['public', 'auth', 'supabase_migrations'].includes(row?.schema) && typeof row.name === 'string'
      && row.name.length > 0 && typeof row.count === 'string' && /^\d+$/.test(row.count), 'backup_manifest_invalid');
    const table = JSON.stringify([row.schema, row.name]);
    demand(!tables.has(table), 'backup_manifest_invalid');
    tables.add(table);
  }
  const completed = Date.parse(m.completedAt);
  demand(Number.isFinite(completed) && new Date(completed).toISOString() === m.completedAt
    && completed <= now && now - completed < 36 * 3600000, 'backup_stale_or_invalid_time');
  demand(fs.existsSync(archive) && fs.lstatSync(archive).isFile(), 'backup_dump_missing');
  demand(fs.statSync(archive).size === m.archiveBytes && await archiveHash(archive) === m.archiveSha256, 'backup_dump_corrupted');
  demand(inspectArchive(archive), 'backup_dump_unreadable');
  return { status: 'passed', tables: tables.size };
}

if (require.main === module) {
  checkBackups(process.argv[2], process.argv[3]).then(result => console.log(JSON.stringify(result)), error => {
    console.error(JSON.stringify({ status: 'failed', code: safeFailure(error) }));
    process.exitCode = 1;
  });
}
module.exports = { checkBackups };
