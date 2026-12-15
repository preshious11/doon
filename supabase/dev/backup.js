// Read-only logical backup of the production database, written OUTSIDE the repo and outside Supabase.
//   node supabase/dev/backup.js [--out C:\path\to\folder] [--label before-migration-123]
// Every table's rows (NDJSON, one file per table) plus the live definitions and a MANIFEST with row counts. Secrets in the Vault are not read.
// Restore: node supabase/dev/restore-check.js <dump folder>   (loads it into doon_test and compares row counts)
//
// Excluded tables (rebuildable operational logs — not needed for recovery):
//   public.candles         — refilled by the market-data scheduler from the data provider
//   public.provider_calls  — written per pipeline call; rebuilt automatically
//   public.ingest_requests — written by the ingestion job; rebuilt automatically
//   public.rule_runs       — dedup log rebuilt on every pipeline pass
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const EXCLUDED_TABLES = new Set(['public.candles', 'public.provider_calls', 'public.ingest_requests', 'public.rule_runs']);

function env(n) {
  if (process.env[n]) return process.env[n];
  const f = path.join(__dirname, '..', '..', '.env.local');
  if (!fs.existsSync(f)) return undefined;
  const l = fs.readFileSync(f, 'utf8').split(/\r?\n/).find((x) => x.startsWith(n + '='));
  return l ? l.slice(n.length + 1).trim() : undefined;
}
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const OUT = arg('--out') || process.env.DOON_BACKUP_DIR || path.join(process.env.USERPROFILE || process.env.HOME, 'doon-backups');
const LABEL = arg('--label') || 'daily';
const BLOCKS = 1000; // about 8 MB of table per query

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

async function withRetry(fn) {
  let last;
  for (let i = 0; i < 4; i += 1) {
    const c = await connect().catch((e) => { last = e; return null; });
    if (!c) continue;
    try { const r = await fn(c); await c.end().catch(() => undefined); return r; } catch (e) { last = e; await c.end().catch(() => undefined); }
  }
  throw last;
}

(async () => {
  // For daily runs, skip if a dump was already taken today (pre-migration runs with --label are always taken).
  if (LABEL === 'daily') {
    const today = new Date().toISOString().slice(0, 10);
    try {
      const existingToday = fs.readdirSync(OUT).some((d) => d.startsWith(`doon-prod-${today}`) && d.endsWith('-daily'));
      if (existingToday) {
        console.log(JSON.stringify({ skipped: true, reason: 'daily dump already taken today' }));
        process.exit(0);
      }
    } catch {}
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dir = path.join(OUT, `doon-prod-${stamp}-${LABEL}`);
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  const info = { label: LABEL, started: new Date().toISOString(), tables: {}, excluded: Array.from(EXCLUDED_TABLES), skipped: {} };
  info.server = (await withRetry((c) => c.query('select version() v'))).rows[0].v;
  const tabs = (await withRetry((c) => c.query(`select table_schema s, table_name t from information_schema.tables where table_type='BASE TABLE' and table_schema in ('public','auth','supabase_migrations') order by 1,2`))).rows;
  for (const { s, t } of tabs) {
    const key = `${s}.${t}`;
    if (EXCLUDED_TABLES.has(key)) continue;
    const q = `"${s}"."${t}"`;
    try {
      // Read the table in ranges of physical blocks (a TID range scan). The old "order by ctid limit/offset" sorted the whole table for every
      // page and wrote tens of MB of temporary files each time, which pushed the database disk towards its limit during every backup.
      const blocks = Number((await withRetry((c) => c.query(`select pg_relation_size('${q.replace(/'/g, "''")}') / current_setting('block_size')::int n`))).rows[0].n);
      const file = path.join(dir, 'data', `${s}.${t}.ndjson`);
      fs.writeFileSync(file, '');
      let total = 0;
      for (let from = 0; from <= blocks; from += BLOCKS) {
        const rows = (await withRetry((c) => c.query(`select row_to_json(x) j from ${q} x where ctid >= '(${from},0)'::tid and ctid < '(${from + BLOCKS},0)'::tid`))).rows;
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
    try { defs.push(...(await withRetry((c) => c.query(q))).rows); } catch (e) { info.skipped[`definitions:${q.slice(8, 24)}`] = e.message.slice(0, 60); }
  }
  fs.writeFileSync(path.join(dir, 'definitions.json'), JSON.stringify(defs));
  info.definitions = defs.length;
  info.finished = new Date().toISOString();
  fs.writeFileSync(path.join(dir, 'MANIFEST.json'), JSON.stringify(info, null, 1));
  const bytes = fs.readdirSync(path.join(dir, 'data')).reduce((a, f) => a + fs.statSync(path.join(dir, 'data', f)).size, 0);
  info.data_bytes = bytes;
  // A backup with anything skipped is not a backup: say so and fail, so nothing that depends on it goes ahead.
  if (Object.keys(info.skipped).length > 0) { console.log(JSON.stringify({ dir, incomplete: true, skipped: info.skipped })); process.exit(3); }
  console.log(JSON.stringify({ dir, tables: Object.keys(info.tables).length, rows: Object.values(info.tables).reduce((a, b) => a + b, 0), data_bytes: bytes, excluded: info.excluded.length, skipped: 0 }));
})().catch((e) => { console.error('BACKUP FAILED:', e.message); process.exit(1); });

// Keep the last 14 daily dumps; dumps taken before a migration or deploy are never deleted automatically.
try {
  const keepDays = 14;
  const root = OUT;
  for (const d of fs.readdirSync(root)) {
    if (!/^doon-prod-.*-daily$/.test(d)) continue;
    const age = (Date.now() - fs.statSync(path.join(root, d)).mtimeMs) / 86400000;
    if (age > keepDays) fs.rmSync(path.join(root, d), { recursive: true, force: true });
  }
} catch {}
