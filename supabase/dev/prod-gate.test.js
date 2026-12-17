// Tests for prod-gate.js hard-cap and soft-budget enforcement.
// Run with: node supabase/dev/prod-gate.test.js
// No external dependencies — uses only Node built-ins and prod-gate.js itself.

'use strict';
const assert = require('node:assert/strict');
const path   = require('node:path');
const fs     = require('node:fs');
const os     = require('node:os');

const gate = require('./prod-gate.js');

async function run() {

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (e) {
    console.error(`  FAIL  ${name}`);
    console.error(`        ${e.message}`);
    failed++;
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function tmpLedger() {
  return path.join(os.tmpdir(), `doon-gate-test-${Date.now()}.jsonl`);
}

// Write synthetic ledger entries totalling `mb` MB for today.
function writeLedger(file, mb) {
  const bytes = Math.round(mb * 1048576);
  const entry = { ts: new Date().toISOString(), operation: 'test', bytes, over_budget: false, notes: '' };
  fs.writeFileSync(file, JSON.stringify(entry) + '\n');
}

// Write a ledger entry dated `daysAgo` days ago (but within the current billing cycle).
function writeLedgerDaysAgo(file, mb, daysAgo) {
  const bytes = Math.round(mb * 1048576);
  const ts = new Date(Date.now() - daysAgo * 86400000).toISOString();
  const entry = { ts, operation: 'test', bytes, over_budget: false, notes: '' };
  fs.appendFileSync(file, JSON.stringify(entry) + '\n');
}

async function runCheck(ledgerFile, { operation = 'test', expectedMb = 0, allowOverBudget = false } = {}) {
  const orig = process.env.DOON_EGRESS_LEDGER;
  const origFlags = process.env.DOON_SKIP_DB_FLAGS;
  process.env.DOON_EGRESS_LEDGER = ledgerFile;
  process.env.DOON_SKIP_DB_FLAGS = '1'; // skip production connection in unit tests
  try {
    return await gate.check({ operation, expectedMb, allowOverBudget });
  } finally {
    if (orig === undefined) delete process.env.DOON_EGRESS_LEDGER;
    else process.env.DOON_EGRESS_LEDGER = orig;
    if (origFlags === undefined) delete process.env.DOON_SKIP_DB_FLAGS;
    else process.env.DOON_SKIP_DB_FLAGS = origFlags;
  }
}

// ── Tests ─────────────────────────────────────────────────────────────────────

console.log('\nprod-gate tests\n');

await test('allows when today + expected is within daily budget', async () => {
  const f = tmpLedger();
  writeLedger(f, 5);         // 5 MB used; 5 + 5 = 10 MB < 20 MB limit
  const r = await runCheck(f, { operation: 'migration', expectedMb: 5, allowOverBudget: false });
  assert.equal(typeof r.todayMb, 'number');
  fs.unlinkSync(f);
});

await test('throws when today + expected exceeds daily budget and allowOverBudget is false', async () => {
  const f = tmpLedger();
  writeLedger(f, 18);        // 18 MB used; 18 + 5 > 20 MB limit
  await assert.rejects(
    () => runCheck(f, { operation: 'migration', expectedMb: 5, allowOverBudget: false }),
    /Budget exceeded/,
  );
  fs.unlinkSync(f);
});

await test('warns but continues when over daily budget and allowOverBudget is true', async () => {
  const f = tmpLedger();
  writeLedger(f, 18);        // 18 MB used; 18 + 5 = 23 MB > 20 MB limit
  process.env.DOON_SKIP_PUSH = '1';
  try {
    const r = await runCheck(f, { operation: 'migration', expectedMb: 5, allowOverBudget: true });
    assert.ok(r.todayMb > 0);  // did not throw
  } finally {
    delete process.env.DOON_SKIP_PUSH;
    fs.unlinkSync(f);
  }
});

await test('throws on hard cap even with allowOverBudget true and no env confirmation', async () => {
  const f = tmpLedger();
  writeLedger(f, gate.HARD_DAILY_CAP_MB - 1);  // 1 MB under hard cap
  const origConfirm = process.env.DOON_ALLOW_OVER_HARD_CAP;
  delete process.env.DOON_ALLOW_OVER_HARD_CAP;
  try {
    await assert.rejects(
      () => runCheck(f, { operation: 'migration', expectedMb: 5, allowOverBudget: true }),
      /HARD CAP exceeded/,
    );
  } finally {
    if (origConfirm !== undefined) process.env.DOON_ALLOW_OVER_HARD_CAP = origConfirm;
    fs.unlinkSync(f);
  }
});

await test('allows hard cap override when DOON_ALLOW_OVER_HARD_CAP=yes is set', async () => {
  const f = tmpLedger();
  writeLedger(f, gate.HARD_DAILY_CAP_MB - 1);  // 1 MB under hard cap
  const origConfirm = process.env.DOON_ALLOW_OVER_HARD_CAP;
  process.env.DOON_ALLOW_OVER_HARD_CAP = 'yes';
  process.env.DOON_SKIP_PUSH = '1';
  try {
    const r = await runCheck(f, { operation: 'migration', expectedMb: 5, allowOverBudget: true });
    assert.ok(r.todayMb > 0);  // did not throw
  } finally {
    if (origConfirm === undefined) delete process.env.DOON_ALLOW_OVER_HARD_CAP;
    else process.env.DOON_ALLOW_OVER_HARD_CAP = origConfirm;
    delete process.env.DOON_SKIP_PUSH;
    fs.unlinkSync(f);
  }
});

await test('freeze blocks non-allowed operations regardless of budget', async () => {
  const f = tmpLedger();
  writeLedger(f, 0);
  await assert.rejects(
    () => runCheck(f, { operation: 'compare', expectedMb: 0 }),
    /FREEZE active/,
  );
  fs.unlinkSync(f);
});

await test('freeze allows migration operation within budget', async () => {
  const f = tmpLedger();
  writeLedger(f, 0);         // empty ledger; 0 + 2 = 2 MB < 20 MB limit
  const r = await runCheck(f, { operation: 'migration', expectedMb: 2, allowOverBudget: false });
  assert.ok(r.todayMb >= 0);
  fs.unlinkSync(f);
});

await test('throws on monthly hard cap even with allowOverBudget true and no env confirmation', async () => {
  const f = tmpLedger();
  // Write 1535 MB (just under 1.5 GB) spread over the last 5 days so daily cap doesn't trigger.
  for (let d = 1; d <= 5; d++) writeLedgerDaysAgo(f, 307, d);  // 307 × 5 = 1535 MB
  const origConfirm = process.env.DOON_ALLOW_OVER_MONTHLY_CAP;
  delete process.env.DOON_ALLOW_OVER_MONTHLY_CAP;
  process.env.DOON_SKIP_PUSH = '1';
  try {
    await assert.rejects(
      () => runCheck(f, { operation: 'migration', expectedMb: 5, allowOverBudget: true }),
      /MONTHLY HARD CAP exceeded/,
    );
  } finally {
    if (origConfirm !== undefined) process.env.DOON_ALLOW_OVER_MONTHLY_CAP = origConfirm;
    else delete process.env.DOON_ALLOW_OVER_MONTHLY_CAP;
    delete process.env.DOON_SKIP_PUSH;
    fs.unlinkSync(f);
  }
});

await test('allows monthly hard cap override when DOON_ALLOW_OVER_MONTHLY_CAP=yes is set', async () => {
  const f = tmpLedger();
  for (let d = 1; d <= 5; d++) writeLedgerDaysAgo(f, 307, d);  // 307 × 5 = 1535 MB
  const origConfirm = process.env.DOON_ALLOW_OVER_MONTHLY_CAP;
  process.env.DOON_ALLOW_OVER_MONTHLY_CAP = 'yes';
  process.env.DOON_SKIP_PUSH = '1';
  try {
    const r = await runCheck(f, { operation: 'migration', expectedMb: 5, allowOverBudget: true });
    assert.ok(r.monthGb > 1);  // did not throw
  } finally {
    if (origConfirm === undefined) delete process.env.DOON_ALLOW_OVER_MONTHLY_CAP;
    else process.env.DOON_ALLOW_OVER_MONTHLY_CAP = origConfirm;
    delete process.env.DOON_SKIP_PUSH;
    fs.unlinkSync(f);
  }
});

await test('dashboard_gb reflects egress_dashboard_bytes from app_flags; monthGb uses ledger only', async () => {
  const f = tmpLedger();
  const mockClient = {
    query: async () => ({ rows: [{ key: 'egress_dashboard_bytes', value: '6367289016' }] }),
  };
  const origLedger = process.env.DOON_EGRESS_LEDGER;
  process.env.DOON_EGRESS_LEDGER = f;
  process.env.DOON_SKIP_PUSH = '1';
  try {
    const r = await gate.check({ operation: 'migration', client: mockClient, allowOverBudget: true });
    // 6367289016 bytes ÷ 1073741824 ≈ 5.93 GB
    assert.ok(r.dashboardGb > 5, `dashboard_gb should be > 5 GB, got ${r.dashboardGb}`);
    // monthGb is now ledger-only: empty ledger file → 0
    assert.ok(r.monthGb < 0.001, `monthGb should come from the ledger (~0), got ${r.monthGb}`);
    assert.ok(r.dashboardGb !== 0, 'dashboard_gb must not be 0 when egress_dashboard_bytes is set');
  } finally {
    if (origLedger === undefined) delete process.env.DOON_EGRESS_LEDGER;
    else process.env.DOON_EGRESS_LEDGER = origLedger;
    delete process.env.DOON_SKIP_PUSH;
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
});

await test('dashboard 5.93 GB with ledger 0.07 GB allows daily-backup', async () => {
  const f = tmpLedger();
  // 71.7 MB (= 0.07 GB) on YESTERDAY so it counts in the monthly total but not today.
  // With the old Math.max bug this would have thrown because max(0.07, 5.93) > 1.5 GB.
  writeLedgerDaysAgo(f, 71.7, 1);
  const mockClient = {
    query: async () => ({ rows: [{ key: 'egress_dashboard_bytes', value: '6367289016' }] }),
  };
  const origLedger = process.env.DOON_EGRESS_LEDGER;
  process.env.DOON_EGRESS_LEDGER = f;
  process.env.DOON_SKIP_PUSH = '1';
  try {
    // daily-backup is in FREEZE_ALLOWED; dashboard (5.93 GB) must NOT trigger the ops hard cap
    const r = await gate.check({ operation: 'daily-backup', expectedMb: 2, client: mockClient });
    assert.ok(r.dashboardGb > 5, `dashboardGb should be > 5, got ${r.dashboardGb}`);
    assert.ok(r.monthGb < 0.5, `monthGb should be ~0.07 GB from ledger, got ${r.monthGb}`);
  } finally {
    if (origLedger === undefined) delete process.env.DOON_EGRESS_LEDGER;
    else process.env.DOON_EGRESS_LEDGER = origLedger;
    delete process.env.DOON_SKIP_PUSH;
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
});

await test('sendPushAlert targets operator_settings, never push_tokens', async () => {
  const src = fs.readFileSync(path.join(__dirname, 'prod-gate.js'), 'utf8');
  assert.ok(
    src.includes("from operator_settings where key = 'push_token'"),
    'sendPushAlert must read the operator token from operator_settings',
  );
  // The comment may mention push_tokens for clarity; check the query line itself.
  assert.ok(
    !src.includes('"select token from push_tokens'),
    'sendPushAlert must not query push_tokens (user device tokens)',
  );
});

  // ── Summary ───────────────────────────────────────────────────────────────────

  console.log(`\n${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

run().catch((e) => { console.error(e); process.exit(1); });
