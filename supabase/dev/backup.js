// Consistent logical archive. Never upload archives as ordinary CI artifacts.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { Client } = require('pg');
const { check, record } = require('./prod-gate.js');

// runBackup(client, dir, options) — testable core: takes an already-connected pg client,
// opens a single REPEATABLE READ transaction, reads all tables, writes MANIFEST.json.
// Returns the manifest object. Does NOT do rate-limiting or prod-gate checks.
async function runBackup(client, dir, options = {}) {
  const { label = 'test', full = false } = options;
  const excluded = full ? [] : Array.from(EXCLUDED_TABLES);
  const info = { label, full, forced: false, started: new Date().toISOString(),
    tables: {}, excluded, skipped: {} };

  await client.query('begin isolation level repeatable read read only');
  const snapshotId = (await client.query('select pg_export_snapshot() s')).rows[0].s;
  info.snapshot_id = snapshotId;
  info.server = (await client.query('select version() v')).rows[0].v;
  const tabs = (await client.query(
    `select table_schema s, table_name t from information_schema.tables
     where table_type='BASE TABLE' and table_schema in ('public','auth','supabase_migrations')
     order by 1,2`)).rows;

  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });

  for (const { s, t } of tabs) {
    const key = `${s}.${t}`;
    if (!full && EXCLUDED_TABLES.has(key)) continue;
    const q = `"${s}"."${t}"`;
    try {
      const blocks = Number((await client.query(
        `select pg_relation_size('${q.replace(/'/g, "''")}') / current_setting('block_size')::int n`
      )).rows[0].n);
      const file = path.join(dir, 'data', `${s}.${t}.ndjson`);
      fs.writeFileSync(file, '');
      let total = 0;
      for (let from = 0; from <= blocks; from += BLOCKS) {
        const rows = (await client.query(
          `select row_to_json(x) j from ${q} x where ctid >= '(${from},0)'::tid and ctid < '(${from + BLOCKS},0)'::tid`
        )).rows;
        if (rows.length) fs.appendFileSync(file, rows.map((r) => JSON.stringify(r.j)).join('\n') + '\n');
        total += rows.length;
      }
      info.tables[key] = total;
    } catch (e) { info.skipped[key] = e.message.slice(0, 80); }
  }

  await client.query('commit');
  info.finished = new Date().toISOString();

  info.checksums = {};
  for (const f of fs.readdirSync(path.join(dir, 'data'))) {
    info.checksums[f] = createHash('sha256').update(fs.readFileSync(path.join(dir, 'data', f))).digest('hex');
  }
  const bytes = fs.readdirSync(path.join(dir, 'data'))
    .reduce((a, f) => a + fs.statSync(path.join(dir, 'data', f)).size, 0);
  info.data_bytes = bytes;
  fs.writeFileSync(path.join(dir, 'MANIFEST.json'), JSON.stringify(info, null, 1));
  return info;
}

module.exports = { runBackup };

const EXCLUDED_TABLES = new Set([
  'public.candles', 'public.provider_calls', 'public.ingest_requests', 'public.rule_runs',
  // High-volume operational tables excluded from slim bases: rebuildable from API/pipeline runs.
  'public.ai_requests', 'public.pipeline_requests',
]);

function env(n) {
  if (process.env[n]) return process.env[n];
  const f = path.join(__dirname, '..', '..', '.env.local');
  if (!fs.existsSync(f)) return undefined;
  const l = fs.readFileSync(f, 'utf8').split(/\r?\n/).find((x) => x.startsWith(n + '='));
  return l ? l.slice(n.length + 1).trim() : undefined;
}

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
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const OUT = arg('--out') || process.env.DOON_BACKUP_DIR || path.join(process.env.USERPROFILE || process.env.HOME, 'doon-backups');
const LABEL = arg('--label') || 'daily';
const FORCE = process.argv.includes('--force');
const FULL  = process.argv.includes('--full');
const BLOCKS = 1000; // about 8 MB of table per query
const NO_INC  = process.argv.includes('--no-incremental'); // force full even when base is fresh
// A new full base is taken on the 25th of each month (monthly cadence).
// INC_MAX_BASE_AGE_DAYS is a safety fallback: if no base exists within this window, a full backup
// runs regardless of the calendar day, so the chain never gets longer than ~35 incrementals.
const INC_MAX_BASE_AGE_DAYS = 35;

// Find the most recent previous backup (base OR incremental) to chain from.
// Returns { dir, manifest, rootBaseAge } where rootBaseAge is how old the root base dump is.
// Returns null when no suitable root base exists (triggers a new full backup instead).
function findPrevious() {
  try {
    // First, verify a fresh-enough root base (non-incremental daily) exists.
    const cutoff = Date.now() - INC_MAX_BASE_AGE_DAYS * 86400000;
    const allDirs = fs.readdirSync(OUT)
      .filter((d) => d.startsWith('doon-prod-') && fs.existsSync(path.join(OUT, d, 'MANIFEST.json')))
      .sort((a, b) => fs.statSync(path.join(OUT, b)).mtimeMs - fs.statSync(path.join(OUT, a)).mtimeMs);

    // Check a root base exists within age limit.
    const hasRecentBase = allDirs.some((d) => {
      if (fs.statSync(path.join(OUT, d)).mtimeMs < cutoff) return false;
      try {
        const m = JSON.parse(fs.readFileSync(path.join(OUT, d, 'MANIFEST.json'), 'utf8'));
        return m.type !== 'incremental' && !Object.keys(m.skipped || {}).length && m.started;
      } catch { return false; }
    });
    if (!hasRecentBase) return null;

    // Chain from the most-recent backup (inc or base).
    for (const d of allDirs) {
      try {
        const m = JSON.parse(fs.readFileSync(path.join(OUT, d, 'MANIFEST.json'), 'utf8'));
        if (Object.keys(m.skipped || {}).length > 0) continue;
        if (!m.started) continue;
        return { dir: d, manifest: m };
      } catch { continue; }
    }
  } catch {}
  return null;
}

async function connect() {
  const c = new Client({
    host: env('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com', port: 5432,
    user: env('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd', password: env('SUPABASE_DB_PASSWORD'),
    database: 'postgres', ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 30000, query_timeout: 240000, // a stuck connection fails and is retried instead of hanging the backup
  });
  c.on('error', () => undefined);
  await c.connect();
  await c.query('set default_transaction_read_only = on');
  return c;
}
function dump(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn('pg_dump', args, { env, shell: false, stdio: ['ignore', 'ignore', 'ignore'] });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error()));
  });
}

async function withRetry(fn) {
  let last;
  for (let i = 0; i < 4; i += 1) {
    const c = await connect().catch((e) => { last = e; return null; });
    if (!c) continue;
    try { const r = await fn(c); await c.end().catch(() => undefined); return r; } catch (e) { last = e; await c.end().catch(() => undefined); }
  }
  throw last;
}

// Write a backup_log row so the server-side check_backup_freshness() cron knows a backup ran.
// Non-fatal: a logging failure must never abort a completed backup.
async function logBackup(dumpName, info) {
  try {
    const c = new Client({
      host: env('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com', port: 5432,
      user: env('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd', password: env('SUPABASE_DB_PASSWORD'),
      database: 'postgres', ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 10000, query_timeout: 15000,
    });
    c.on('error', () => undefined);
    await c.connect();
    await c.query(
      'insert into backup_log (dump_name, tables, rows_total, data_bytes, ok) values ($1, $2, $3, $4, true)',
      [dumpName, Object.keys(info.tables).length,
       Object.values(info.tables).reduce((a, b) => a + b, 0),
       typeof info.data_bytes === 'number' ? info.data_bytes : null],
    );
    await c.end().catch(() => {});
  } catch {}
}

if (require.main === module) {
(async () => {
  const allowOver  = process.argv.includes('--allow-over-budget');
  // On the 25th of each month: always take a new full (monthly) base regardless of a recent base.
  const now        = new Date();
  const isMonthlyBaseDay = now.getUTCDate() === 25;
  const prevInfo   = !FULL && !NO_INC && !isMonthlyBaseDay ? findPrevious() : null;
  const isInc      = !!prevInfo;
  const expectedMb = FULL ? 97 : (isInc ? 2 : 15);
  const checkResult = await check({ operation: 'daily-backup', expectedMb, allowOverBudget: allowOver });
  // overBudget means this run actually pushed past the soft limit — not just that --allow-over-budget was passed.
  const actuallyOver = (checkResult.todayMb + expectedMb > checkResult.dailyMb) ||
    (checkResult.monthGb + expectedMb / 1024 > checkResult.monthlyGb);

  // Rate limit: skip if a daily backup already ran today (UTC calendar day), unless --force.
  // Using calendar-day (not rolling 24 h) ensures the 03:30 UTC scheduler always fires even when
  // a migration backup ran the previous day at e.g. 09:59 UTC (which would be < 24 h away).
  if (!FORCE) {
    const startOfTodayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    try {
      const recentDump = fs.readdirSync(OUT).find((d) => d.startsWith('doon-prod-') && fs.statSync(path.join(OUT, d)).mtimeMs >= startOfTodayUtc);
      if (recentDump) {
        console.log(JSON.stringify({ skipped: true, reason: 'a backup already ran today (UTC)', existing: recentDump, hint: 'pass --force to override' }));
        process.exit(0);
      }
    } catch {}
  }

  // 60-minute checksum guard for --force: skip if data hasn't changed since the last dump.
  // apply-migration.js and deploy-function.js pass --force, but a migration or deploy often fires
  // several in quick succession. If nothing was written, skip the redundant snapshot.
  if (FORCE) {
    const cutoff60 = Date.now() - 3600000;
    try {
      const dirs = fs.readdirSync(OUT).filter((d) => d.startsWith('doon-prod-') && fs.statSync(path.join(OUT, d)).mtimeMs > cutoff60);
      dirs.sort((a, b) => fs.statSync(path.join(OUT, b)).mtimeMs - fs.statSync(path.join(OUT, a)).mtimeMs);
      const recent = dirs[0];
      if (recent) {
        const prevManifest = JSON.parse(fs.readFileSync(path.join(OUT, recent, 'MANIFEST.json'), 'utf8'));
        const prevTables = prevManifest.tables;
        if (prevTables && Object.keys(prevTables).length > 0) {
          const currentCounts = await withRetry(async (c) => {
            const result = {};
            for (const key of Object.keys(prevTables)) {
              const [s, t] = key.split('.');
              const { rows } = await c.query(`select count(*)::int n from "${s}"."${t}"`);
              result[key] = rows[0].n;
            }
            return result;
          });
          const checksumMatch = Object.keys(prevTables).every((k) => prevTables[k] === currentCounts[k]);
          if (checksumMatch) {
            console.log(JSON.stringify({ skipped: true, reason: 'row counts unchanged from recent forced dump; skipping redundant snapshot', existing: recent, tables_checked: Object.keys(prevTables).length }));
            process.exit(0);
          }
        }
      }
    } catch {}
  }

  // ── Incremental backup ───────────────────────────────────────────────────────
  if (isInc) {
    const { dir: base, manifest: baseMfst } = prevInfo;
    // Chain from the previous backup's timestamp, not from the root base.
    // This keeps each increment small (only rows changed since the last dump).
    const since = baseMfst.started;
    const stamp  = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const incDir = path.join(OUT, `doon-prod-${stamp}-${LABEL}-inc`);
    fs.mkdirSync(path.join(incDir, 'data'), { recursive: true });
    const info = {
      type: 'incremental', base, since, label: LABEL, full: false, forced: FORCE,
      started: new Date().toISOString(), tables: {}, excluded: Array.from(EXCLUDED_TABLES), skipped: {},
    };
    // Single REPEATABLE READ transaction for consistent incremental snapshot.
    const incClient = await connect();
    try {
      await incClient.query('begin isolation level repeatable read read only');
      info.snapshot_id = (await incClient.query('select pg_export_snapshot() s')).rows[0].s;
      info.server = (await incClient.query('select version() v')).rows[0].v;

      // Build a map of time-tracking columns per table (prefer updated_at > created_at > recorded_at).
      const timeColRows = (await incClient.query(`
        select table_schema s, table_name t, column_name col
        from information_schema.columns
        where table_schema = 'public'
          and column_name in ('updated_at','created_at','recorded_at')
        order by table_schema, table_name,
          case column_name when 'updated_at' then 1 when 'created_at' then 2 else 3 end`)).rows;
      const timeCol = {};
      for (const r of timeColRows) { if (!timeCol[`${r.s}.${r.t}`]) timeCol[`${r.s}.${r.t}`] = r.col; }

      for (const key of Object.keys(baseMfst.tables || {})) {
        if (EXCLUDED_TABLES.has(key)) continue;
        const [s, t] = key.split('.');
        const q = `"${s}"."${t}"`;
        try {
          const col = timeCol[key];
          let rows;
          if (col) {
            rows = (await incClient.query(
              `select row_to_json(x) j from ${q} x where "${col}" > $1::timestamptz`, [since],
            )).rows;
          } else {
            const { rows: [cnt] } = await incClient.query(`select count(*)::int n from ${q}`);
            if (cnt.n === baseMfst.tables[key]) { info.tables[key] = 0; continue; }
            rows = (await incClient.query(`select row_to_json(x) j from ${q} x`)).rows;
          }
          const file = path.join(incDir, 'data', `${s}.${t}.ndjson`);
          fs.writeFileSync(file, rows.length ? rows.map((r) => JSON.stringify(r.j)).join('\n') + '\n' : '');
          info.tables[key] = rows.length;
        } catch (e) { info.skipped[key] = e.message.slice(0, 80); }
      }

      // Write definitions (provides a point-in-time schema snapshot).
      const defs = [];
      const dq = [
        `select 'function' k, p.proname n, pg_get_functiondef(p.oid) d from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind in ('f','p')`,
        `select 'cron' k, jobname n, schedule||' '||command d from cron.job`,
      ];
      for (const q of dq) { try { defs.push(...(await incClient.query(q)).rows); } catch {} }
      await incClient.query('commit');
      fs.writeFileSync(path.join(incDir, 'definitions.json'), JSON.stringify(defs));
      info.definitions = defs.length;
    } catch (e) {
      await incClient.query('rollback').catch(() => {});
      throw e;
    } finally {
      await incClient.end().catch(() => {});
    }
    info.finished = new Date().toISOString();
    info.checksums = {};
    for (const f of fs.readdirSync(path.join(incDir, 'data'))) {
      info.checksums[f] = createHash('sha256').update(fs.readFileSync(path.join(incDir, 'data', f))).digest('hex');
    }
    const bytes = fs.readdirSync(path.join(incDir, 'data'))
      .reduce((a, f) => a + fs.statSync(path.join(incDir, 'data', f)).size, 0);
    info.data_bytes = bytes;
    fs.writeFileSync(path.join(incDir, 'MANIFEST.json'), JSON.stringify(info, null, 1));
    if (Object.keys(info.skipped).length > 0) {
      console.log(JSON.stringify({ dir: incDir, incomplete: true, skipped: info.skipped }));
      process.exit(3);
    }
    const changed = Object.entries(info.tables).filter(([, n]) => n > 0).length;
    await logBackup(path.basename(incDir), info);
    record('daily-backup', bytes, { overBudget: actuallyOver });
    console.log(JSON.stringify({
      dir: incDir, type: 'incremental', base, tables_checked: Object.keys(info.tables).length,
      tables_changed: changed, changed_rows: Object.values(info.tables).reduce((a, b) => a + b, 0),
      data_bytes: bytes, since,
    }));
    process.exit(0);
  }

  // ── Full/slim backup (original path) ──────────────────────────────────────
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const fullSuffix = FULL ? '-full' : '';
  const dir = path.join(OUT, `doon-prod-${stamp}-${LABEL}${fullSuffix}`);
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  const excluded = FULL ? [] : Array.from(EXCLUDED_TABLES);
  const info = { label: LABEL, full: FULL, forced: FORCE, started: new Date().toISOString(), tables: {}, excluded, skipped: {} };
  // Single REPEATABLE READ transaction so all table reads see the same consistent snapshot.
  const snapClient = await connect();
  try {
    await snapClient.query('begin isolation level repeatable read read only');
    info.snapshot_id = (await snapClient.query('select pg_export_snapshot() s')).rows[0].s;
    info.server = (await snapClient.query('select version() v')).rows[0].v;
    const tabs = (await snapClient.query(`select table_schema s, table_name t from information_schema.tables where table_type='BASE TABLE' and table_schema in ('public','auth','supabase_migrations') order by 1,2`)).rows;
    for (const { s, t } of tabs) {
      const key = `${s}.${t}`;
      if (!FULL && EXCLUDED_TABLES.has(key)) continue;
      const q = `"${s}"."${t}"`;
      try {
        // Read the table in ranges of physical blocks (a TID range scan). The old "order by ctid limit/offset" sorted the whole table for every
        // page and wrote tens of MB of temporary files each time, which pushed the database disk towards its limit during every backup.
        const blocks = Number((await snapClient.query(`select pg_relation_size('${q.replace(/'/g, "''")}') / current_setting('block_size')::int n`)).rows[0].n);
        const file = path.join(dir, 'data', `${s}.${t}.ndjson`);
        fs.writeFileSync(file, '');
        let total = 0;
        for (let from = 0; from <= blocks; from += BLOCKS) {
          const rows = (await snapClient.query(`select row_to_json(x) j from ${q} x where ctid >= '(${from},0)'::tid and ctid < '(${from + BLOCKS},0)'::tid`)).rows;
          if (rows.length) fs.appendFileSync(file, rows.map((r) => JSON.stringify(r.j)).join('\n') + '\n');
          total += rows.length;
        }
        info.tables[key] = total;
      } catch (e) { info.skipped[key] = e.message.slice(0, 80); }
    }
    const defs = [];
    const queries = [
      `select 'function' k, p.proname n, pg_get_functiondef(p.oid) d from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind in ('f','p')`,
      `select 'view' k, c.relname n, pg_get_viewdef(c.oid) d from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('v','m')`,
      `select 'trigger' k, tgname n, pg_get_triggerdef(t.oid) d from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not tgisinternal`,
      `select 'policy' k, policyname n, format('%s on %s.%s for %s using %s check %s', policyname, schemaname, tablename, cmd, qual, with_check) d from pg_policies where schemaname='public'`,
      `select 'index' k, indexname n, indexdef d from pg_indexes where schemaname='public'`,
      `select 'column' k, table_name||'.'||column_name n, data_type||' '||coalesce(column_default,'')||' '||is_nullable d from information_schema.columns where table_schema='public'`,
      `select 'cron' k, jobname n, schedule||' '||command d from cron.job`,
    ];
    for (const q of queries) {
      try { defs.push(...(await snapClient.query(q)).rows); } catch (e) { info.skipped[`definitions:${q.slice(8, 24)}`] = e.message.slice(0, 60); }
    }
    await snapClient.query('commit');
    fs.writeFileSync(path.join(dir, 'definitions.json'), JSON.stringify(defs));
    info.definitions = defs.length;
  } catch (e) {
    await snapClient.query('rollback').catch(() => {});
    throw e;
  } finally {
    await snapClient.end().catch(() => {});
  }
  info.finished = new Date().toISOString();
  info.checksums = {};
  for (const f of fs.readdirSync(path.join(dir, 'data'))) {
    info.checksums[f] = createHash('sha256').update(fs.readFileSync(path.join(dir, 'data', f))).digest('hex');
  }
  const bytes = fs.readdirSync(path.join(dir, 'data')).reduce((a, f) => a + fs.statSync(path.join(dir, 'data', f)).size, 0);
  info.data_bytes = bytes;
  fs.writeFileSync(path.join(dir, 'MANIFEST.json'), JSON.stringify(info, null, 1));
  // A backup with anything skipped is not a backup: say so and fail, so nothing that depends on it goes ahead.
  if (Object.keys(info.skipped).length > 0) { console.log(JSON.stringify({ dir, incomplete: true, skipped: info.skipped })); process.exit(3); }
  await logBackup(path.basename(dir), info);
  record('daily-backup', bytes, { overBudget: actuallyOver });
  console.log(JSON.stringify({ dir, tables: Object.keys(info.tables).length, rows: Object.values(info.tables).reduce((a, b) => a + b, 0), data_bytes: bytes, excluded: excluded.length, full: FULL, forced: FORCE }));
})().catch((e) => { console.error('BACKUP FAILED:', e.message); process.exit(1); });

// Retention: keep last 14 daily slim dumps; keep last 28 days of weekly full dumps; never auto-delete pre-migration or pre-deploy dumps.
try {
  const root = OUT;
  for (const d of fs.readdirSync(root)) {
    const stat = fs.statSync(path.join(root, d));
    const ageDays = (Date.now() - stat.mtimeMs) / 86400000;
    if (/^doon-prod-.*-daily$/.test(d) && ageDays > 14) fs.rmSync(path.join(root, d), { recursive: true, force: true });
    if (/^doon-prod-.*-weekly-full$/.test(d) && ageDays > 28) fs.rmSync(path.join(root, d), { recursive: true, force: true });
  }
} catch {}
}
