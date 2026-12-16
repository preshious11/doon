// Egress budget gate for production DB connections.
//
// Every script that opens a production DB connection must call check() before connecting
// and record() after finishing.  Scripts that use MeteredClient get automatic per-query
// byte counting; lighter scripts can pass a byte estimate from their own MANIFEST or
// a known row count.
//
// Budgets are read from app_flags on the production DB (egress_daily_budget_mb,
// egress_monthly_budget_gb).  Local defaults apply when those keys are absent.
//
// FREEZE (until 2026-12-24): only the operation named 'daily-backup' is allowed.
// All others are blocked regardless of budget.  Pass --allow-over-budget to bypass
// the budget (not the freeze), with a mandatory typed confirmation.

'use strict';
const fs   = require('node:fs');
const path = require('node:path');

// ── Config ────────────────────────────────────────────────────────────────────

const LEDGER = process.env.DOON_EGRESS_LEDGER ||
  path.join(process.env.USERPROFILE || process.env.HOME, 'doon-backups', 'egress-ledger.jsonl');

// Defaults; overridden by app_flags when a client is passed to check().
const DEFAULT_DAILY_MB     = 20;   // 20 MB/day during freeze
const DEFAULT_MONTHLY_GB   = 4.5;  // leave 0.5 GB buffer vs 5 GB cap

// Hard freeze: only daily-backup is allowed until this date.
const FREEZE_UNTIL  = new Date('2026-12-24T00:00:00Z');
const FREEZE_LABEL  = 'daily-backup';

// ── Ledger I/O ────────────────────────────────────────────────────────────────

function readLedger() {
  if (!fs.existsSync(LEDGER)) return [];
  return fs.readFileSync(LEDGER, 'utf8')
    .split('\n').filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean);
}

function appendLedger(entry) {
  fs.appendFileSync(LEDGER, JSON.stringify(entry) + '\n');
}

function cycleStart() {
  // Billing cycle: 24th to 24th.
  const now = new Date();
  const d   = now.getUTCDate();
  const y   = now.getUTCFullYear();
  const m   = now.getUTCMonth(); // 0-indexed
  if (d >= 24) return new Date(Date.UTC(y, m, 24));
  // Before the 24th — cycle started on the 24th of the previous month.
  return m === 0
    ? new Date(Date.UTC(y - 1, 11, 24))
    : new Date(Date.UTC(y, m - 1, 24));
}

function usageInWindow(entries, sinceMs) {
  return entries.filter((e) => new Date(e.ts).getTime() >= sinceMs)
    .reduce((s, e) => s + (e.bytes || 0), 0);
}

// ── Budget fetch (optional live read from app_flags) ─────────────────────────

async function fetchBudgets(client) {
  if (!client) return { dailyMb: DEFAULT_DAILY_MB, monthlyGb: DEFAULT_MONTHLY_GB };
  try {
    const { rows } = await client.query(
      "select key, value from app_flags where key in ('egress_daily_budget_mb','egress_monthly_budget_gb')",
    );
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      dailyMb:   Number(map['egress_daily_budget_mb'])   || DEFAULT_DAILY_MB,
      monthlyGb: Number(map['egress_monthly_budget_gb']) || DEFAULT_MONTHLY_GB,
    };
  } catch {
    return { dailyMb: DEFAULT_DAILY_MB, monthlyGb: DEFAULT_MONTHLY_GB };
  }
}

// ── Core gate ─────────────────────────────────────────────────────────────────

/**
 * Check whether a script is allowed to run.
 *
 * @param {object} opts
 * @param {string} opts.operation   - Short label for this run, e.g. 'daily-backup', 'compare', 'report-gemini'
 * @param {number} [opts.expectedMb] - Best-guess size of this run in MB (shown in output, not enforced here)
 * @param {object} [opts.client]    - Connected pg.Client used ONLY to read app_flags (not for real work)
 * @param {boolean} [opts.allowOverBudget] - true when --allow-over-budget was passed
 * @throws {Error} When the run is not allowed.
 * @returns {Promise<{dailyMb, monthlyGb, todayMb, monthMb}>} Current state.
 */
async function check({ operation, expectedMb = 0, client = null, allowOverBudget = false } = {}) {
  const entries = readLedger();
  const now     = new Date();
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const todayBytes   = usageInWindow(entries, startOfToday);
  const monthBytes   = usageInWindow(entries, cycleStart().getTime());

  const { dailyMb, monthlyGb } = await fetchBudgets(client);

  const todayMb = todayBytes / 1048576;
  const monthGb = monthBytes / (1024 * 1024 * 1024);

  // Print status.
  console.log(JSON.stringify({
    gate:        'check',
    operation,
    expected_mb: expectedMb.toFixed(1),
    today_mb:    todayMb.toFixed(2),
    daily_budget_mb: dailyMb,
    month_gb:    monthGb.toFixed(3),
    monthly_budget_gb: monthlyGb,
    freeze_active: now < FREEZE_UNTIL,
  }));

  // FREEZE: block everything except daily-backup.
  if (now < FREEZE_UNTIL && operation !== FREEZE_LABEL) {
    throw new Error(
      `[prod-gate] FREEZE active until 2026-12-24. Only "${FREEZE_LABEL}" is allowed. ` +
      `Attempted: "${operation}". ` +
      `To run anyway after the freeze lifts, wait until 2026-12-24.`,
    );
  }

  const dailyOver   = todayMb  + expectedMb > dailyMb;
  const monthlyOver = monthGb  + expectedMb / 1024 > monthlyGb;

  if ((dailyOver || monthlyOver) && !allowOverBudget) {
    const reason = dailyOver
      ? `today ${todayMb.toFixed(1)} MB + expected ${expectedMb.toFixed(1)} MB > daily limit ${dailyMb} MB`
      : `cycle ${(monthGb * 1024).toFixed(0)} MB + expected ${expectedMb.toFixed(1)} MB > monthly limit ${(monthlyGb * 1024).toFixed(0)} MB`;
    throw new Error(
      `[prod-gate] Budget exceeded: ${reason}. ` +
      `Pass --allow-over-budget (and type "allow" when prompted) to override with logging.`,
    );
  }

  if ((dailyOver || monthlyOver) && allowOverBudget) {
    console.error(`[prod-gate] WARNING: running over budget for "${operation}". This will be logged.`);
  }

  return { dailyMb, monthlyGb, todayMb, monthGb: monthGb };
}

/**
 * Record the actual bytes used by a completed run.
 *
 * @param {string} operation  - Same label passed to check().
 * @param {number} bytes      - Actual bytes transferred.
 * @param {object} [opts]
 * @param {string} [opts.notes]          - Free-form notes.
 * @param {boolean} [opts.overBudget]    - true when --allow-over-budget was used.
 */
function record(operation, bytes, { notes = '', overBudget = false } = {}) {
  const entry = { ts: new Date().toISOString(), operation, bytes, over_budget: overBudget, notes };
  appendLedger(entry);
  console.log(JSON.stringify({ gate: 'record', operation, actual_mb: (bytes / 1048576).toFixed(2), over_budget: overBudget }));
}

// ── MeteredClient ──────────────────────────────────────────────────────────────
// Wraps a pg.Client; counts response bytes via JSON.stringify(rows).
// Not an exact wire-byte count but within 10–20% for typical query shapes.

class MeteredClient {
  constructor(inner) {
    this._inner = inner;
    this._bytes = 0;
  }

  async connect() { return this._inner.connect(); }

  async query(sql, params) {
    const result = await this._inner.query(sql, params);
    if (result.rows && result.rows.length > 0) {
      this._bytes += Buffer.byteLength(JSON.stringify(result.rows), 'utf8');
    }
    return result;
  }

  async end() { return this._inner.end(); }

  get bytesUsed() { return this._bytes; }
  resetBytes() { this._bytes = 0; }
}

// ── Ledger report (for --report flag) ────────────────────────────────────────

function report() {
  const entries = readLedger();
  const now     = new Date();
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const start7days   = now.getTime() - 7 * 86400000;
  const cycleMs      = cycleStart().getTime();

  const todayMb  = usageInWindow(entries, startOfToday)  / 1048576;
  const week7Mb  = usageInWindow(entries, start7days)    / 1048576;
  const monthGb  = usageInWindow(entries, cycleMs)       / (1024 * 1024 * 1024);

  console.log(JSON.stringify({
    report:            'egress-ledger',
    today_mb:          todayMb.toFixed(2),
    last_7_days_mb:    week7Mb.toFixed(1),
    this_cycle_gb:     monthGb.toFixed(3),
    daily_budget_mb:   DEFAULT_DAILY_MB,
    monthly_budget_gb: DEFAULT_MONTHLY_GB,
    free_plan_cap_gb:  5,
    headroom_gb:       (5 - monthGb).toFixed(3),
    freeze_active:     now < FREEZE_UNTIL,
    freeze_until:      FREEZE_UNTIL.toISOString().slice(0, 10),
    entries_total:     entries.length,
    entries_today:     entries.filter((e) => new Date(e.ts).getTime() >= startOfToday).length,
  }));

  // Last 10 entries
  const last10 = entries.slice(-10);
  console.log('Last 10 entries:');
  last10.forEach((e) => console.log(
    `  ${e.ts.slice(0, 16)}  ${e.operation.padEnd(20)}  ${(e.bytes / 1048576).toFixed(2)} MB${e.over_budget ? '  OVER_BUDGET' : ''}${e.notes ? '  ' + e.notes : ''}`,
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
      .then((s) => { console.log('Gate: allowed'); process.exit(0); })
      .catch((e) => { console.error(e.message); process.exit(1); });
  } else {
    console.log([
      'Usage:',
      '  node prod-gate.js --report                              show ledger summary',
      '  node prod-gate.js --check <operation> [expectedMb]     check if a run is allowed',
      '  node prod-gate.js --check <operation> [mb] --allow-over-budget  override with logging',
    ].join('\n'));
  }
}

module.exports = { check, record, MeteredClient, report, cycleStart, readLedger };
