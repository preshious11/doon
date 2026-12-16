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

async function runCheck(ledgerFile, { operation = 'test', expectedMb = 0, allowOverBudget = false } = {}) {
  const orig = process.env.DOON_EGRESS_LEDGER;
  process.env.DOON_EGRESS_LEDGER = ledgerFile;
  try {
    return await gate.check({ operation, expectedMb, allowOverBudget });
  } finally {
    if (orig === undefined) delete process.env.DOON_EGRESS_LEDGER;
    else process.env.DOON_EGRESS_LEDGER = orig;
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
  const r = await runCheck(f, { operation: 'migration', expectedMb: 5, allowOverBudget: true });
  assert.ok(r.todayMb > 0);  // did not throw
  fs.unlinkSync(f);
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
  try {
    const r = await runCheck(f, { operation: 'migration', expectedMb: 5, allowOverBudget: true });
    assert.ok(r.todayMb > 0);  // did not throw
  } finally {
    if (origConfirm === undefined) delete process.env.DOON_ALLOW_OVER_HARD_CAP;
    else process.env.DOON_ALLOW_OVER_HARD_CAP = origConfirm;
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

  // ── Summary ───────────────────────────────────────────────────────────────────

  console.log(`\n${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

run().catch((e) => { console.error(e); process.exit(1); });
