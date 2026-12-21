// Applies one migration file to PRODUCTION: first a backup (backup.js), then the migration in one transaction, recorded in schema_migrations.
//   node supabase/dev/apply-migration.js supabase/migrations/<file>.sql
// Run it only after the migration has passed on doon_test. If the backup fails, nothing is applied.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { Client } = require('pg');
const { check, record } = require('./prod-gate.js');
function env(n) {
  if (process.env[n]) return process.env[n];
  const l = fs.readFileSync(path.join(__dirname, '..', '..', '.env.local'), 'utf8').split(/\r?\n/).find((x) => x.startsWith(n + '='));
  return l ? l.slice(n.length + 1).trim() : undefined;
}
(async () => {
  // 'migration' is freeze-allowed; budget 2 MB covers schema snapshot + migration SQL.
  await check({ operation: 'migration', expectedMb: 2, allowOverBudget: true });
  const file = process.argv[2];
  if (!file) throw new Error('give the migration file');
  const base = path.basename(file, '.sql');
  if (!/^\d{14}_\w+$/.test(base)) throw new Error('migration_file_invalid');
  const [version, ...rest] = base.split('_');
  // The backup and the update keep the database busy, so scheduled jobs may fail to start for a minute. Until the time set here they do not
  // trip the circuit breaker. If this script stops early, the window simply runs out after an hour.
  await maintenance(60);
  try {
    await apply(file, version, rest);
    record('migration', 2 * 1024 * 1024); // 2 MB: schema snapshot + migration SQL
  } finally {
    await maintenance(5);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });

function client() {
  return new Client({ host: env('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com', port: 5432, user: env('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd', password: env('SUPABASE_DB_PASSWORD'), database: 'postgres', ssl: { rejectUnauthorized: false } });
}

async function maintenance(minutes) {
  const c = client();
  try {
    await c.connect();
    await c.query("update app_flags set value = $1 where key = 'maintenance_until'", [new Date(Date.now() + minutes * 60 * 1000).toISOString()]);
  } catch (e) {
    console.error('could not set the maintenance window:', e.message);
  } finally {
    await c.end().catch(() => undefined);
  }
}

async function apply(file, version, rest) {
  // Check applied-ness BEFORE taking the backup so "already applied" costs nothing.
  const c0 = client();
  await c0.connect();
  const alreadyApplied = (await c0.query('select 1 from supabase_migrations.schema_migrations where version=$1', [version])).rowCount;
  await c0.end();
  if (alreadyApplied) { console.log('already applied', version); return; }

  const backup = spawnSync(process.execPath, [path.join(__dirname, 'backup.js'), '--label', `before-migration-${version}`, '--force', '--allow-over-budget'], { stdio: 'inherit' });
  if (backup.status !== 0) throw new Error('backup failed; nothing was applied');
  const sql = fs.readFileSync(file, 'utf8');
  const c = client();
  await c.connect();
  await c.query('begin');
  try {
    await c.query("set local lock_timeout='20s'");
    await c.query(sql);
    await c.query('insert into supabase_migrations.schema_migrations(version,name,statements) values($1,$2,$3)', [version, rest.join('_'), [sql]]);
    await c.query('commit');
    console.log('applied', version, rest.join('_'));
  } catch (e) { await c.query('rollback'); console.error('FAILED, rolled back:', e.message); process.exitCode = 1; }
  await c.end();
}
