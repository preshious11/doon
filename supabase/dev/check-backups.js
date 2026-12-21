// Fails loudly when the newest backup is incomplete, stale, or missing a consistent snapshot,
// and records good backups in backup_log. Alerts the owner on failure.
//   node supabase/dev/check-backups.js        (run daily after the backup; exit code 0 = fine, 1 = problem)
const fs = require('fs');
const path = require('path');
const { createHash } = require('node:crypto');
const { Client } = require('pg');
const { record, sendPushAlert } = require('./prod-gate.js');
function env(n) {
  if (process.env[n]) return process.env[n];
  const f = path.join(__dirname, '..', '..', '.env.local');
  if (!fs.existsSync(f)) return undefined;
  const l = fs.readFileSync(f, 'utf8').split(/\r?\n/).find((x) => x.startsWith(n + '='));
  return l ? l.slice(n.length + 1).trim() : undefined;
}

const MIN_TABLES = 10;
const MAX_AGE_HOURS = 26;

function demand(cond, code) {
  if (!cond) { const e = new Error(code); e.code = code; throw e; }
}

// checkBackups(root, environment, now) — verifies the newest NDJSON backup under root/.
// Checks freshness (< 26 h), required metadata fields, snapshot_id presence,
// and per-file checksums when the MANIFEST includes them.
async function checkBackups(root, environment, now = Date.now()) {
  demand(typeof root === 'string' && path.isAbsolute(root) &&
    ['staging', 'production'].includes(environment), 'backup_monitor_configuration_required');

  const names = fs.readdirSync(root)
    .filter(n => n.startsWith('doon-prod-') && fs.lstatSync(path.join(root, n)).isDirectory())
    .sort();
  demand(names.length > 0, 'backup_missing');

  const dir = path.join(root, names.at(-1));
  const manifestPath = path.join(dir, 'MANIFEST.json');
  demand(fs.existsSync(manifestPath), 'backup_manifest_missing');
  demand(fs.statSync(manifestPath).size <= 1024 * 1024, 'backup_manifest_invalid');

  const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  demand(m && typeof m.tables === 'object' && typeof m.skipped === 'object' &&
    typeof m.started === 'string' && typeof m.finished === 'string', 'backup_manifest_invalid');

  const finished = Date.parse(m.finished);
  demand(Number.isFinite(finished) && finished <= now, 'backup_manifest_invalid');
  demand(now - finished < MAX_AGE_HOURS * 3600000, 'backup_stale');

  demand(Object.keys(m.skipped).length === 0, 'backup_tables_skipped');
  demand(Object.keys(m.tables).length >= MIN_TABLES, 'backup_too_few_tables');
  demand(typeof m.snapshot_id === 'string' && m.snapshot_id.length > 0, 'backup_snapshot_missing');

  if (m.checksums && typeof m.checksums === 'object') {
    for (const [file, expectedHash] of Object.entries(m.checksums)) {
      const filePath = path.join(dir, 'data', file);
      demand(fs.existsSync(filePath), 'backup_file_missing');
      const actual = createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
      demand(actual === expectedHash, 'backup_file_tampered');
    }
  }

  return { status: 'passed', tables: Object.keys(m.tables).length,
    type: m.type || (m.full ? 'full' : 'slim'), snapshot_id: m.snapshot_id };
}

module.exports = { checkBackups };

if (require.main === module) {
  const ROOT = env('DOON_BACKUP_DIR') || process.env.DOON_BACKUP_DIR ||
    path.join(process.env.USERPROFILE || process.env.HOME, 'doon-backups');

  function newest() {
    try {
      const dirs = fs.readdirSync(ROOT)
        .filter(n => n.startsWith('doon-prod-') && fs.lstatSync(path.join(ROOT, n)).isDirectory())
        .sort();
      if (!dirs.length) return null;
      const d = dirs.at(-1);
      return { d, dir: path.join(ROOT, d) };
    } catch { return null; }
  }

  (async () => {
    let problem = null; let info = null; let dump = null;
    try {
      dump = newest();
      if (!dump) problem = 'no backup found';
      else {
        const file = path.join(dump.dir, 'MANIFEST.json');
        if (!fs.existsSync(file)) problem = `the newest backup (${dump.d}) has no manifest: it did not finish`;
        else {
          info = JSON.parse(fs.readFileSync(file, 'utf8'));
          const n = Object.keys(info.tables || {}).length;
          const skipped = Object.keys(info.skipped || {}).length;
          const ageH = (Date.now() - new Date(info.finished || 0).getTime()) / 3600000;
          if (skipped > 0) problem = `the newest backup skipped ${skipped} table(s)`;
          else if (n < MIN_TABLES) problem = `the newest backup holds only ${n} tables`;
          else if (!(ageH < MAX_AGE_HOURS)) problem = `the newest backup is ${Math.round(ageH)} hours old`;
          else if (!info.snapshot_id) problem = 'the newest backup is missing snapshot_id (not taken in a consistent transaction)';
        }
      }
    } catch (e) { problem = 'could not read the backup folder: ' + e.message; }
    if (problem) await sendPushAlert('Backup check failed', problem);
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
}
