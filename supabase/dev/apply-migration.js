// Applies one migration file to PRODUCTION: first a backup (backup.js), then the migration in one transaction, recorded in schema_migrations.
//   node supabase/dev/apply-migration.js supabase/migrations/<file>.sql
// Run it only after the migration has passed on doon_test. If the backup fails, nothing is applied.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { Client } = require('pg');
function env(n) {
  if (process.env[n]) return process.env[n];
  const l = fs.readFileSync(path.join(__dirname, '..', '..', '.env.local'), 'utf8').split(/\r?\n/).find((x) => x.startsWith(n + '='));
  return l ? l.slice(n.length + 1).trim() : undefined;
}
(async () => {
  const file = process.argv[2];
  if (!file) throw new Error('give the migration file');
  const base = path.basename(file, '.sql');
  const [version, ...rest] = base.split('_');
  const backup = spawnSync(process.execPath, [path.join(__dirname, 'backup.js'), '--label', `before-migration-${version}`], { stdio: 'inherit' });
  if (backup.status !== 0) throw new Error('backup failed; nothing was applied');
  const sql = fs.readFileSync(file, 'utf8');
  const c = new Client({ host: env('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com', port: 5432, user: env('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd', password: env('SUPABASE_DB_PASSWORD'), database: 'postgres', ssl: { rejectUnauthorized: false } });
  await c.connect();
  if ((await c.query('select 1 from supabase_migrations.schema_migrations where version=$1', [version])).rowCount) { console.log('already applied', version); await c.end(); return; }
  await c.query('begin');
  try {
    await c.query("set local lock_timeout='20s'");
    await c.query(sql);
    await c.query('insert into supabase_migrations.schema_migrations(version,name,statements) values($1,$2,$3)', [version, rest.join('_'), [sql]]);
    await c.query('commit');
    console.log('applied', version, rest.join('_'));
  } catch (e) { await c.query('rollback'); console.error('FAILED, rolled back:', e.message); process.exitCode = 1; }
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
