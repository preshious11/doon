// Consistent logical archive. Never upload archives as ordinary CI artifacts.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { Client } = require('pg');
const { approval, demand, safeFailure } = require('../../scripts/release/contract.cjs');
const { connection, identity } = require('../../scripts/release/connection.cjs');
const { archiveInventory, slimTables, tableKey } = require('./backup-inventory');

async function recentBackup(root, environment) {
  const now = Date.now();
  const archives = fs.readdirSync(root).filter(name => /^doon-backup-\d{8}T\d{6}Z\.private$/.test(name)).sort().reverse();
  for (const name of archives) {
    const directory = path.join(root, name);
    demand(fs.lstatSync(directory).isDirectory(), 'backup_directory_invalid');
    const manifestPath = path.join(directory, 'manifest.json');
    const info = fs.lstatSync(manifestPath);
    demand(info.isFile() && info.size <= 1024 * 1024, 'backup_manifest_invalid');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const completed = Date.parse(manifest.completedAt);
    demand(manifest.environment === environment && manifest.includesVault === false &&
      Number.isFinite(completed) && new Date(completed).toISOString() === manifest.completedAt &&
      completed <= now, 'backup_manifest_invalid');
    archiveInventory(manifest);
    if (now - completed >= 24 * 3600000) continue;
    const archive = path.join(directory, 'database.dump');
    const stat = fs.lstatSync(archive);
    demand(stat.isFile() && stat.size > 0 && stat.size === manifest.archiveBytes &&
      await archiveHash(archive) === manifest.archiveSha256, 'backup_dump_corrupted');
    return true;
  }
  return false;
}
async function archiveHash(file) {
  const digest = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) digest.update(chunk);
  return digest.digest('hex');
}
function dump(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn('pg_dump', args, { env, shell: false, stdio: ['ignore', 'ignore', 'ignore'] });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error()));
  });
}
async function backup(client, a, file, env, dumpArchive = dump, { full = false, force = false } = {}) {
  demand(path.isAbsolute(file), 'absolute_backup_path_required');
  const repository = path.dirname(require.resolve('../../package.json'));
  const normalize = value => process.platform === 'win32' ? value.toLowerCase() : value;
  const parent = normalize(fs.realpathSync(path.dirname(file)));
  const repo = normalize(fs.realpathSync(repository));
  demand(parent !== repo && !parent.startsWith(repo + path.sep) && !fs.existsSync(file) &&
    !fs.existsSync(file + '.private'), 'private_new_backup_required');
  const config = connection(a, env, 'backup');
  await identity(client, a, config.user);
  const { rows: [rights] } = await client.query(`select exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','auth','supabase_migrations') and c.relkind in ('r','p')
    and has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')) as writable`);
  demand(rights?.writable === false, 'backup_role_must_be_read_only');
  // Serialize the limit and creation within the approved private output root.
  const lock = path.join(parent, '.doon-backup.lock');
  fs.mkdirSync(lock, { mode: 0o700 });
  try {
    if (!force && await recentBackup(parent, a.environment)) return { status: 'skipped', reason: 'backup_within_24_hours' };
    await client.query('begin isolation level repeatable read read only');
    const { rows: [snapshot] } = await client.query('select pg_export_snapshot() as snapshot');
    const { rows: tables } = await client.query(`select n.nspname as schema,c.relname as name from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname in ('public','auth','supabase_migrations') and c.relkind='r' order by 1,2`);
    // Count rows without ordering and let pg_dump stream table data from this snapshot.
    const counts = [];
    const excludedData = [];
    const quote = s => '"' + s.replaceAll('"', '""') + '"';
    for (const t of tables) {
      if (!full && slimTables.has(tableKey(t))) {
        excludedData.push(tableKey(t));
        continue;
      }
      const { rows: [r] } = await client.query('select count(*)::text as count from ' + quote(t.schema) + '.' + quote(t.name));
      counts.push({ ...t, count: r.count });
    }
    fs.mkdirSync(file + '.private', { mode: 0o700 });
    const archive = path.join(file + '.private', 'database.dump');
    await dumpArchive(['--format=custom', '--no-owner', '--no-acl', '--snapshot=' + snapshot.snapshot,
      '--schema=public', '--schema=auth', '--schema=supabase_migrations',
      ...excludedData.map(table => '--exclude-table-data=' + table), '--file=' + archive], {
      PATH: env.PATH, SystemRoot: env.SystemRoot, PGHOST: config.host, PGPORT: String(config.port),
      PGDATABASE: config.database, PGUSER: config.user, PGPASSWORD: config.password,
      PGSSLMODE: 'verify-full', PGSSLROOTCERT: a.database.caFile || 'system', PGCONNECT_TIMEOUT: '10',
    });
    const evidence = { format: 1, environment: a.environment, sourceSha: a.sourceSha,
      archiveSha256: await archiveHash(archive), archiveBytes: fs.statSync(archive).size,
      completedAt: new Date().toISOString(), counts, includesVault: false,
      mode: full ? 'full' : 'slim', forced: force, excludedData };
    archiveInventory(evidence);
    demand(evidence.archiveBytes > 0, 'backup_dump_empty');
    await client.query('commit');
    const directory = file + '.private';
    fs.writeFileSync(path.join(directory, 'manifest.tmp'), JSON.stringify(evidence), { flag: 'wx', mode: 0o600 });
    fs.renameSync(path.join(directory, 'manifest.tmp'), path.join(directory, 'manifest.json'));
    return { status: 'passed', archiveSha256: evidence.archiveSha256, archiveBytes: evidence.archiveBytes,
      mode: evidence.mode, tables: counts.length };
  } catch (e) { await client.query('rollback').catch(() => {}); throw e; }
  finally { fs.rmdirSync(lock); }
}
async function main(env = process.env) {
  let client;
  try {
    const flags = process.argv.slice(3);
    demand(process.argv.length >= 3 && flags.every(flag => flag === '--full' || flag === '--force') &&
      new Set(flags).size === flags.length && env.DOON_RELEASE_APPROVAL, 'backup_configuration_required');
    demand(/^doon-backup-\d{8}T\d{6}Z$/.test(path.basename(process.argv[2])), 'backup_prefix_invalid');
    const a = JSON.parse(env.DOON_RELEASE_APPROVAL);
    approval(a, a.environment, a.manifestSha256, a.sourceSha);
    client = new Client(connection(a, env, 'backup')); await client.connect();
    console.log(JSON.stringify(await backup(client, a, process.argv[2], env, dump, {
      full: flags.includes('--full'), force: flags.includes('--force'),
    })));
  } catch (e) { console.error(JSON.stringify({ status: 'failed', code: safeFailure(e) })); process.exitCode = 1; }
  finally { if (client) await client.end().catch(() => { process.exitCode = 1; }); }
}
if (require.main === module) void main();
module.exports = { backup, archiveHash };
