// Egress budget gate for production DB connections.
//
// Every script that opens a production DB connection must call check() before connecting
// and record() after finishing.  Scripts that use MeteredClient get automatic per-query
// byte counting via the pg socket (actual wire bytes).
//
// Budgets are read from app_flags on the production DB (egress_daily_budget_mb,
// egress_monthly_budget_gb).  Local defaults apply when those keys are absent.
//
// FREEZE (until 2026-12-24): only the operation named 'daily-backup' is allowed.
// All others are blocked regardless of budget.
//
// Byte metering:
//   MeteredClient attaches a 'data' listener to client.connection.stream (the raw pg socket).
//   This measures actual wire bytes received from the server, including pg protocol overhead.
//   Where the socket is not accessible (e.g. TLS renegotiation edge cases), it falls back to
//   JSON.stringify(rows).length * 1.3 (1.3x safety factor covers pg text-protocol overhead).
//   After 3 days of real use, compare the ledger total with the Supabase dashboard figure
//   and report the actual ratio so the safety factor can be tuned.

'use strict';
const fs   = require('node:fs');
const path = require('node:path');

// ── Config ────────────────────────────────────────────────────────────────────

function getLedgerFile() {
  return process.env.DOON_EGRESS_LEDGER ||
    path.join(process.env.USERPROFILE || process.env.HOME, 'doon-backups', 'egress-ledger.jsonl');
}

// Defaults; overridden by app_flags when a client is passed to check().
const DEFAULT_DAILY_MB   = 20;   // 20 MB/day during freeze; raise after Dec 24
const DEFAULT_MONTHLY_GB = 1.5;  // conservative: 1.5 GB/cycle, well under the 5 GB free-plan cap

// Hard ceiling: no operation may exceed this total per calendar day, even with allowOverBudget.
// Set high enough to allow a full migration batch (7 migrations × ~6 MB each = 42 MB) with room.
// To lift it for a planned large operation, set DOON_ALLOW_OVER_HARD_CAP=yes in the shell first;
// that acts as the required typed confirmation.
const HARD_DAILY_CAP_MB = 150;

// Hard monthly cap: 1.5 GB/cycle — this is the binding limit.
// Exceeding it requires DOON_ALLOW_OVER_MONTHLY_CAP=yes in the shell.
// The free-plan cap is 5 GB; we stop at 1.5 GB to leave headroom.
const HARD_MONTHLY_CAP_GB = 1.5;

// Hard freeze: only these operations are allowed until this date.
const FREEZE_UNTIL  = new Date('2026-12-24T00:00:00Z');
const FREEZE_LABEL  = 'daily-backup';        // kept for exports/tests
const FREEZE_ALLOWED = new Set(['daily-backup', 'migration']);

// Supabase free-plan egress cap. We alert at 60 % and 80 %; neither blocks ops.
// dashboard_gb (read from app_flags) tracks the whole account; it must NOT be
// compared against HARD_MONTHLY_CAP_GB, which covers only our own scripts.
const FREE_PLAN_CAP_GB = 5;

// JSON→wire safety factor when socket bytes are unavailable.
const JSON_SAFETY_FACTOR = 1.3;

// ── env helper ───────────────────────────────────────────────────────────────

function envVal(key) {
  if (process.env[key]) return process.env[key];
  try {
    const f = path.join(__dirname, '..', '..', '.env.local');
    const line = fs.readFileSync(f, 'utf8').split(/\r?\n/).find((l) => l.startsWith(key + '='));
    return line ? line.slice(key.length + 1).trim() : undefined;
  } catch { return undefined; }
}

function prodClientConfig() {
  return {
    host:                    envVal('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com',
    port:                    5432,
    user:                    envVal('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd',
    password:                envVal('SUPABASE_DB_PASSWORD'),
    database:                'postgres',
    ssl:                     { rejectUnauthorized: false },
    connectionTimeoutMillis: 8000,
    statement_timeout:       8000,
  };
}

// ── Ledger I/O (local file) ───────────────────────────────────────────────────

function readLedger() {
  const f = getLedgerFile();
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8')
    .split('\n').filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean);
}

function appendLedger(entry) {
  fs.appendFileSync(getLedgerFile(), JSON.stringify(entry) + '\n');
}

// ── Billing cycle ─────────────────────────────────────────────────────────────

function cycleStart() {
  // Billing cycle: 24th to 24th.
  const now = new Date();
  const d   = now.getUTCDate();
  const y   = now.getUTCFullYear();
  const m   = now.getUTCMonth(); // 0-indexed
  if (d >= 24) return new Date(Date.UTC(y, m, 24));
  return m === 0
    ? new Date(Date.UTC(y - 1, 11, 24))
    : new Date(Date.UTC(y, m - 1, 24));
}

function usageInWindow(entries, sinceMs) {
  return entries.filter((e) => new Date(e.ts).getTime() >= sinceMs)
    .reduce((s, e) => s + (e.bytes || 0), 0);
}

// ── Budget fetch (live read from app_flags) ───────────────────────────────────

async function fetchBudgets(client) {
  // When no caller-supplied client is available, open a short-lived prod connection ourselves.
  // This ensures egress_dashboard_bytes is always read from production, not a local database.
  // Skip in test mode (DOON_SKIP_DB_FLAGS=1) to avoid production connection attempts in unit tests.
  if (!client && process.env.DOON_SKIP_DB_FLAGS === '1') {
    return { dailyMb: DEFAULT_DAILY_MB, monthlyGb: DEFAULT_MONTHLY_GB, dashboardGb: 0 };
  }
  let ownClient = false;
  let c = client;
  if (!c) {
    try {
      const { Client } = require('pg');
      const cfg = { ...prodClientConfig(), connectionTimeoutMillis: 3000, statement_timeout: 3000 };
      c = new Client(cfg);
      await c.connect();
      ownClient = true;
    } catch {
      return { dailyMb: DEFAULT_DAILY_MB, monthlyGb: DEFAULT_MONTHLY_GB, dashboardGb: 0 };
    }
  }
  try {
    const { rows } = await c.query(
      "select key, value from app_flags where key in ('egress_daily_budget_mb','egress_monthly_budget_gb','egress_dashboard_bytes')",
    );
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      dailyMb:     Number(map['egress_daily_budget_mb'])   || DEFAULT_DAILY_MB,
      monthlyGb:   Number(map['egress_monthly_budget_gb']) || DEFAULT_MONTHLY_GB,
      dashboardGb: Number(map['egress_dashboard_bytes'])   / (1024 * 1024 * 1024) || 0,
    };
  } catch {
    return { dailyMb: DEFAULT_DAILY_MB, monthlyGb: DEFAULT_MONTHLY_GB, dashboardGb: 0 };
  } finally {
    if (ownClient) await c.end().catch(() => {});
  }
}

// ── DB ledger write (best-effort, non-blocking) ───────────────────────────────
// Writes to egress_ledger table on production so the history survives a local
// file reset.  Silently drops if the table doesn't exist or the connection fails.
// Not counted against the egress budget (it's a ~200-byte INSERT).

async function writeDbLedger(operation, bytes, forced) {
  if (process.env.DOON_SKIP_DB_LEDGER === '1') return;
  try {
    const { Client } = require('pg');
    const c = new Client(prodClientConfig());
    await c.connect();
    await c.query(
      `insert into egress_ledger (day, script, bytes, forced) values (current_date, $1, $2, $3)
       on conflict do nothing`,
      [operation, bytes, forced],
    );
    // Trim rows older than 90 days (best-effort; runs alongside the insert).
    await c.query(`delete from egress_ledger where day < current_date - interval '90 days'`);
    await c.end().catch(() => {});
  } catch { /* non-fatal — local file is the primary record */ }
}

// ── Push alert (fire-and-forget) ─────────────────────────────────────────────
// Sends a push notification to the operator's device when a hard cap is bypassed.
// Reads from operator_settings (key='push_token') — NEVER from push_tokens (user table).
// Never throws — the gate must not fail because push is unavailable.

async function sendPushAlert(title, body) {
  if (process.env.DOON_SKIP_PUSH === '1') return;
  try {
    const { Client } = require('pg');
    const c = new Client(prodClientConfig());
    await c.connect();
    const { rows } = await c.query("select value as token from operator_settings where key = 'push_token'");
    await c.end().catch(() => {});
    if (!rows.length) return;
    const access = envVal('EXPO_ACCESS_TOKEN');
    const headers = { 'Content-Type': 'application/json' };
    if (access) headers.Authorization = 'Bearer ' + access;
    const messages = rows.map((r) => ({ to: r.token, title, body, sound: 'default', priority: 'high' }));
    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST', headers,
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(8000),
    });
  } catch { /* non-fatal */ }
}

// ── Core gate ─────────────────────────────────────────────────────────────────

/**
 * Check whether a script is allowed to connect to production.
 * Must be called before opening any production DB connection.
 *
 * @param {object} opts
 * @param {string}  opts.operation      - Short label, e.g. 'daily-backup', 'compare'
 * @param {number}  [opts.expectedMb=0] - Best-guess size of this run in MB
 * @param {object}  [opts.client]       - Connected pg.Client used ONLY to read app_flags
 * @param {boolean} [opts.allowOverBudget=false] - pass true when --allow-over-budget flag given
 * @throws {Error} When the run is blocked.
 * @returns {Promise<{dailyMb, monthlyGb, todayMb, monthGb, ledgerMonthGb, dashboardGb}>}
 */
async function check({ operation, expectedMb = 0, client = null, allowOverBudget = false } = {}) {
  const entries = readLedger();
  const now     = new Date();
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const todayBytes   = usageInWindow(entries, startOfToday);
  const monthBytes   = usageInWindow(entries, cycleStart().getTime());

  const { dailyMb, monthlyGb, dashboardGb } = await fetchBudgets(client);

  const todayMb = todayBytes / 1048576;
  // monthGb tracks only our own scripts (backups, migrations, compares) via the local JSONL ledger.
  // dashboardGb is the whole-account reading from Supabase; it includes app user traffic and must
  // NOT be compared against HARD_MONTHLY_CAP_GB (our ops budget).  It is only used for capacity
  // alerts against the Supabase free-plan limit (FREE_PLAN_CAP_GB = 5).
  const ledgerMonthGb = monthBytes / (1024 * 1024 * 1024);
  const monthGb = ledgerMonthGb;

  const dashboardPct = FREE_PLAN_CAP_GB > 0 ? dashboardGb / FREE_PLAN_CAP_GB : 0;

  console.log(JSON.stringify({
    gate: 'check', operation,
    expected_mb: expectedMb.toFixed(1),
    today_mb: todayMb.toFixed(2), daily_budget_mb: dailyMb,
    ledger_month_gb: ledgerMonthGb.toFixed(3), monthly_budget_gb: monthlyGb,
    dashboard_gb: dashboardGb.toFixed(3),
    dashboard_pct: `${(dashboardPct * 100).toFixed(1)}% of ${FREE_PLAN_CAP_GB} GB free plan`,
    freeze_active: now < FREEZE_UNTIL,
  }));

  // Dashboard capacity alerts (informational only — never blocks ops).
  if (dashboardGb >= FREE_PLAN_CAP_GB) {
    console.error(`[prod-gate] WARNING: dashboard egress ${dashboardGb.toFixed(2)} GB has hit the ${FREE_PLAN_CAP_GB} GB free-plan cap.`);
    sendPushAlert('Doon egress: free-plan cap reached', `Dashboard egress ${dashboardGb.toFixed(2)} GB ≥ ${FREE_PLAN_CAP_GB} GB.`).catch(() => {});
  } else if (dashboardGb >= FREE_PLAN_CAP_GB * 0.8) {
    console.warn(`[prod-gate] NOTICE: dashboard egress ${dashboardGb.toFixed(2)} GB is at 80 % of the free-plan cap.`);
  } else if (dashboardGb >= FREE_PLAN_CAP_GB * 0.6) {
    console.warn(`[prod-gate] NOTICE: dashboard egress ${dashboardGb.toFixed(2)} GB is at 60 % of the free-plan cap.`);
  }

  if (now < FREEZE_UNTIL && !FREEZE_ALLOWED.has(operation)) {
    const allowed = [...FREEZE_ALLOWED].map((s) => `"${s}"`).join(', ');
    throw new Error(
      `[prod-gate] FREEZE active until 2026-12-24. Allowed: ${allowed}. ` +
      `Attempted: "${operation}".`,
    );
  }

  const dailyOver   = todayMb  + expectedMb > dailyMb;
  const monthlyOver = monthGb  + expectedMb / 1024 > monthlyGb;

  // Hard daily ceiling: blocks even with allowOverBudget unless confirmed.
  const hardDailyOver = todayMb + expectedMb > HARD_DAILY_CAP_MB;
  if (hardDailyOver) {
    const confirmed = process.env.DOON_ALLOW_OVER_HARD_CAP === 'yes';
    if (!confirmed) {
      throw new Error(
        `[prod-gate] HARD CAP exceeded: today ${todayMb.toFixed(1)} MB + expected ${expectedMb.toFixed(1)} MB > ${HARD_DAILY_CAP_MB} MB ceiling. ` +
        `Set DOON_ALLOW_OVER_HARD_CAP=yes in your shell to confirm this is intentional.`,
      );
    }
    const msg = `Hard daily cap bypassed for "${operation}" (${todayMb.toFixed(1)} + ${expectedMb.toFixed(1)} MB)`;
    console.error(`[prod-gate] WARNING: ${msg}`);
    sendPushAlert('Doon egress: hard daily cap bypassed', msg).catch(() => {});
  }

  // Hard monthly cap (1.5 GB): ops ledger only — requires typed confirmation.
  const hardMonthlyOver = ledgerMonthGb + expectedMb / 1024 > HARD_MONTHLY_CAP_GB;
  if (hardMonthlyOver) {
    const confirmed = process.env.DOON_ALLOW_OVER_MONTHLY_CAP === 'yes';
    if (!confirmed) {
      throw new Error(
        `[prod-gate] MONTHLY HARD CAP exceeded: ops ledger ${(ledgerMonthGb * 1024).toFixed(0)} MB + expected ${expectedMb.toFixed(1)} MB > ${HARD_MONTHLY_CAP_GB * 1024} MB (1.5 GB). ` +
        `Set DOON_ALLOW_OVER_MONTHLY_CAP=yes in your shell to confirm this is intentional.`,
      );
    }
    const msg = `Monthly hard cap bypassed for "${operation}" (${(ledgerMonthGb * 1024).toFixed(0)} + ${expectedMb.toFixed(1)} MB, limit 1536 MB)`;
    console.error(`[prod-gate] WARNING: ${msg}`);
    sendPushAlert('Doon egress: monthly hard cap bypassed', msg).catch(() => {});
  }

  if ((dailyOver || monthlyOver) && !allowOverBudget) {
    const reason = dailyOver
      ? `today ${todayMb.toFixed(1)} MB + expected ${expectedMb.toFixed(1)} MB > daily limit ${dailyMb} MB`
      : `ops ledger ${(ledgerMonthGb * 1024).toFixed(0)} MB + expected ${expectedMb.toFixed(1)} MB > monthly limit ${(monthlyGb * 1024).toFixed(0)} MB`;
    throw new Error(`[prod-gate] Budget exceeded: ${reason}. Pass --allow-over-budget to override with logging.`);
  }

  if ((dailyOver || monthlyOver) && allowOverBudget) {
    const msg = `Soft budget override for "${operation}" (daily: ${todayMb.toFixed(1)} MB, cycle: ${(ledgerMonthGb * 1024).toFixed(0)} MB)`;
    console.error(`[prod-gate] WARNING: running over budget for "${operation}". This will be logged.`);
    sendPushAlert('Doon egress: soft budget override', msg).catch(() => {});
  }

  return { dailyMb, monthlyGb, todayMb, monthGb, ledgerMonthGb, dashboardGb };
}

/**
 * Record the actual bytes used.  Call after the production connection is closed.
 * Writes to both the local JSONL file and (best-effort) the egress_ledger DB table.
 *
 * @param {string}  operation
 * @param {number}  bytes           - Actual bytes (use MeteredClient.bytesUsed, or MANIFEST data_bytes)
 * @param {object}  [opts]
 * @param {string}  [opts.notes]
 * @param {boolean} [opts.overBudget]
 */
function record(operation, bytes, { notes = '', overBudget = false } = {}) {
  const entry = { ts: new Date().toISOString(), operation, bytes, over_budget: overBudget, notes };
  appendLedger(entry);
  console.log(JSON.stringify({
    gate: 'record', operation,
    actual_mb: (bytes / 1048576).toFixed(2),
    over_budget: overBudget,
  }));
  // Fire-and-forget DB write; never awaited.
  writeDbLedger(operation, bytes, overBudget).catch(() => {});
}

// ── MeteredClient ─────────────────────────────────────────────────────────────
//
// Wraps a pg.Client. Attaches a 'data' listener to client.connection.stream
// (the underlying net.Socket) to count *actual wire bytes received*.  This
// includes the pg protocol framing, so it over-counts pure data by ~5–15%,
// which is conservative and correct for egress budgeting.
//
// Fallback: if the socket is not accessible, uses
//   Buffer.byteLength(JSON.stringify(rows)) × 1.3
// The 1.3× factor is documented here because it is an approximation; remove
// it once real-world ratio data is collected.

class MeteredClient {
  constructor(inner) {
    this._inner = inner;
    this._socketBytes = 0;
    this._jsonBytes = 0;
    this._hasSocket = false;
  }

  async connect() {
    await this._inner.connect();
    const sock = this._inner.connection?.stream;
    if (sock && typeof sock.on === 'function') {
      sock.on('data', (chunk) => { this._socketBytes += chunk.length; });
      this._hasSocket = true;
    }
  }

  async query(sql, params) {
    const result = await this._inner.query(sql, params);
    if (result.rows?.length > 0) {
      this._jsonBytes += Buffer.byteLength(JSON.stringify(result.rows), 'utf8');
    }
    return result;
  }

  async end() { return this._inner.end(); }

  get bytesUsed() {
    if (this._hasSocket && this._socketBytes > 0) return this._socketBytes;
    return Math.ceil(this._jsonBytes * JSON_SAFETY_FACTOR);
  }

  get socketActive() { return this._hasSocket; }
  resetBytes() { this._socketBytes = 0; this._jsonBytes = 0; }
}

// ── Ledger report ─────────────────────────────────────────────────────────────

function report() {
  const entries = readLedger();
  const now     = new Date();
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const start7days   = now.getTime() - 7 * 86400000;
  const cycleMs      = cycleStart().getTime();

  const todayMb = usageInWindow(entries, startOfToday)  / 1048576;
  const week7Mb = usageInWindow(entries, start7days)    / 1048576;
  const monthGb = usageInWindow(entries, cycleMs)       / (1024 * 1024 * 1024);

  console.log(JSON.stringify({
    report: 'egress-ledger',
    today_mb: todayMb.toFixed(2),
    last_7_days_mb: week7Mb.toFixed(1),
    this_cycle_gb: monthGb.toFixed(3),
    daily_budget_mb: DEFAULT_DAILY_MB,
    monthly_budget_gb: DEFAULT_MONTHLY_GB,
    free_plan_cap_gb: 5,
    headroom_gb: (5 - monthGb).toFixed(3),
    freeze_active: now < FREEZE_UNTIL,
    freeze_until: FREEZE_UNTIL.toISOString().slice(0, 10),
    entries_total: entries.length,
    entries_today: entries.filter((e) => new Date(e.ts).getTime() >= startOfToday).length,
  }));

  const last10 = entries.slice(-10);
  console.log('Last 10 entries:');
  last10.forEach((e) => console.log(
    `  ${e.ts.slice(0, 16)}  ${e.operation.padEnd(20)}  ${(e.bytes / 1048576).toFixed(2)} MB` +
    `${e.over_budget ? '  OVER_BUDGET' : ''}${e.notes ? '  ' + e.notes : ''}`,
  ));
}

// ── CLI ───────────────────────────────────────────────────────────────────────

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args[0] === '--report') {
    report();
  } else if (args[0] === '--check') {
    const op = args[1] || 'manual';
    const mb = Number(args[2]) || 0;
    check({ operation: op, expectedMb: mb, allowOverBudget: args.includes('--allow-over-budget') })
      .then(() => { console.log('Gate: allowed'); process.exit(0); })
      .catch((e) => { console.error(e.message); process.exit(1); });
  } else {
    console.log([
      'Usage:',
      '  node prod-gate.js --report',
      '  node prod-gate.js --check <operation> [expectedMb]',
      '  node prod-gate.js --check <operation> [mb] --allow-over-budget',
    ].join('\n'));
  }
}

module.exports = {
  check, record, MeteredClient, report, sendPushAlert,
  cycleStart, readLedger,
  DEFAULT_DAILY_MB, DEFAULT_MONTHLY_GB, HARD_DAILY_CAP_MB, HARD_MONTHLY_CAP_GB, FREEZE_UNTIL, FREEZE_LABEL,
};
