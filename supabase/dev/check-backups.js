// Fails loudly when the newest backup is incomplete or older than 36 hours, and records good backups in backup_log. Alerts the owner on failure.
//   node supabase/dev/check-backups.js        (run daily after the backup; exit code 0 = fine, 1 = problem)
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { check, record } = require('./prod-gate.js');
function env(n) {
  if (process.env[n]) return process.env[n];
  const l = fs.readFileSync(path.join(__dirname, '..', '..', '.env.local'), 'utf8').split(/\r?\n/).find((x) => x.startsWith(n + '='));
  return l ? l.slice(n.length + 1).trim() : undefined;
}

async function checkBackups(root, environment, now = Date.now(), inspectArchive = inspectDump) {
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
    && m.includesVault === false && Number.isSafeInteger(m.archiveBytes) && m.archiveBytes > 0, 'backup_manifest_invalid');
  const expected = archiveInventory(m);
  const completed = Date.parse(m.completedAt);
  demand(Number.isFinite(completed) && new Date(completed).toISOString() === m.completedAt
    && completed <= now && now - completed < 36 * 3600000, 'backup_stale_or_invalid_time');
  demand(fs.existsSync(archive) && fs.lstatSync(archive).isFile(), 'backup_dump_missing');
  demand(fs.statSync(archive).size === m.archiveBytes && await archiveHash(archive) === m.archiveSha256, 'backup_dump_corrupted');
  const actual = inspectArchive(archive);
  demand(actual, 'backup_dump_unreadable');
  demand(sameTables(expected.tables, actual.tables) && sameTables(expected.data, actual.data), 'backup_archive_inventory_mismatch');
  return { status: 'passed', tables: expected.tables.size, mode: expected.mode, archiveBytes: m.archiveBytes };
}
(async () => {
  await check({ operation: 'check-backups', expectedMb: 0.1 });
  let problem = null; let info = null; let dump = null;
  try {
    dump = newest();
    if (!dump) problem = 'no backup found';
    else {
      const file = path.join(ROOT, dump.d, 'MANIFEST.json');
      if (!fs.existsSync(file)) problem = `the newest backup (${dump.d}) has no manifest: it did not finish`;
      else {
        info = JSON.parse(fs.readFileSync(file, 'utf8'));
        const n = Object.keys(info.tables || {}).length;
        const skipped = Object.keys(info.skipped || {}).length;
        const ageH = (Date.now() - new Date(info.finished || 0).getTime()) / 3600000;
        if (skipped > 0) problem = `the newest backup skipped ${skipped} table(s)`;
        else if (n < MIN_TABLES) problem = `the newest backup holds only ${n} tables`;
        else if (!(ageH < MAX_AGE_HOURS)) problem = `the newest backup is ${Math.round(ageH)} hours old`;
      }
    }
  } catch (e) { problem = 'could not read the backup folder: ' + e.message; }
  const c = new Client({ host: env('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com', port: 5432, user: env('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd', password: env('SUPABASE_DB_PASSWORD'), database: 'postgres', ssl: { rejectUnauthorized: false } });
  try {
    await c.connect();
    if (problem) {
      await c.query("select raise_operator_alert('backup_failed', $1, 'critical', interval '12 hours')", [`Backup check failed: ${problem}.`]);
      console.error('BACKUP CHECK FAILED:', problem);
      process.exitCode = 1;
    } else {
      const rows = Object.values(info.tables).reduce((a, b) => a + b, 0);
      const dataBytes = typeof info.data_bytes === 'number' ? info.data_bytes : null;
      await c.query('insert into backup_log (dump_name, tables, rows_total, data_bytes, ok) values ($1, $2, $3, $4, true)', [dump.d, Object.keys(info.tables).length, rows, dataBytes]);
      console.log(`backup ok: ${dump.d}, ${Object.keys(info.tables).length} tables, ${rows} rows${dataBytes != null ? `, ${(dataBytes / 1048576).toFixed(1)} MB` : ''}`);
    }
  } catch (e) {
    console.error('BACKUP CHECK FAILED (could not record it):', e.message, problem || '');
    process.exitCode = 1;
  } finally {
    await c.end().catch(() => undefined);
    record('check-backups', 1024); // ~1 KB: reads one backup_log row + writes one alert or log entry
  }
})();
