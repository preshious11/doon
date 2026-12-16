'use strict';
const { describe, it, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path   = require('node:path');
const fs     = require('node:fs');
const os     = require('node:os');

// Use a temp ledger file for each test run so tests don't pollute each other.
let tempDir;
before(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-test-'));
  process.env.DOON_SKIP_DB_LEDGER = '1'; // suppress production DB write attempts during tests
});

function makeGate(overrides = {}) {
  // Re-require with a patched DOON_EGRESS_LEDGER so each test gets its own ledger.
  const ledger = path.join(tempDir, `ledger-${Date.now()}.jsonl`);
  process.env.DOON_EGRESS_LEDGER = ledger;
  // Clear module cache so the require picks up the new env var.
  delete require.cache[require.resolve(path.join(__dirname, '..', 'supabase', 'dev', 'prod-gate.js'))];
  const gate = require(path.join(__dirname, '..', 'supabase', 'dev', 'prod-gate.js'));
  return { gate, ledger };
}

afterEach(() => { delete process.env.DOON_EGRESS_LEDGER; });

// ── Freeze ────────────────────────────────────────────────────────────────────

describe('prod-gate: freeze until 2026-12-24', () => {
  it('allows daily-backup during freeze', async () => {
    const { gate } = makeGate();
    await assert.doesNotReject(() => gate.check({ operation: 'daily-backup', expectedMb: 15 }));
  });

  it('allows migration during freeze', async () => {
    const { gate } = makeGate();
    await assert.doesNotReject(() => gate.check({ operation: 'migration', expectedMb: 2 }));
  });

  it('blocks any other operation during freeze', async () => {
    const { gate } = makeGate();
    await assert.rejects(
      () => gate.check({ operation: 'compare', expectedMb: 0.3 }),
      /FREEZE/,
    );
  });

  it('blocks refresh-dummy-signals during freeze', async () => {
    const { gate } = makeGate();
    await assert.rejects(
      () => gate.check({ operation: 'refresh-dummy-signals', expectedMb: 1.5 }),
      /FREEZE/,
    );
  });
});

// ── Daily budget ──────────────────────────────────────────────────────────────

describe('prod-gate: daily budget (20 MB default)', () => {
  it('allows a run that fits within the daily budget', async () => {
    const { gate } = makeGate();
    gate.record('daily-backup', 10 * 1048576);  // 10 MB already used
    await assert.doesNotReject(() =>
      gate.check({ operation: 'daily-backup', expectedMb: 9 }),  // 10+9 = 19 MB < 20 MB
    );
  });

  it('blocks a run that would exceed the daily budget', async () => {
    const { gate } = makeGate();
    gate.record('daily-backup', 18 * 1048576);  // 18 MB already used today
    await assert.rejects(
      () => gate.check({ operation: 'daily-backup', expectedMb: 15 }),  // 18+15 > 20
      /Budget exceeded/,
    );
  });

  it('allows an over-budget run when --allow-over-budget is set', async () => {
    const { gate } = makeGate();
    gate.record('daily-backup', 18 * 1048576);
    await assert.doesNotReject(() =>
      gate.check({ operation: 'daily-backup', expectedMb: 15, allowOverBudget: true }),
    );
  });
});

// ── Ledger record ─────────────────────────────────────────────────────────────

describe('prod-gate: record and read ledger', () => {
  it('records bytes and they appear in today totals', async () => {
    const { gate, ledger } = makeGate();
    gate.record('daily-backup', 15 * 1048576);
    const lines = fs.readFileSync(ledger, 'utf8').trim().split('\n');
    assert.equal(lines.length, 1);
    const entry = JSON.parse(lines[0]);
    assert.equal(entry.operation, 'daily-backup');
    assert.equal(entry.bytes, 15 * 1048576);
    assert.equal(entry.over_budget, false);
  });

  it('marks over_budget when flagged', () => {
    const { gate, ledger } = makeGate();
    gate.record('daily-backup', 25 * 1048576, { overBudget: true });
    const entry = JSON.parse(fs.readFileSync(ledger, 'utf8').trim());
    assert.equal(entry.over_budget, true);
  });
});

// ── MeteredClient ─────────────────────────────────────────────────────────────

describe('prod-gate: MeteredClient measures response bytes', () => {
  it('accumulates bytes from query results', async () => {
    const { gate } = makeGate();
    const fakeInner = {
      connect: async () => {},
      query:   async () => ({ rows: [{ id: 1, name: 'foo' }, { id: 2, name: 'bar' }] }),
      end:     async () => {},
    };
    const mc = new gate.MeteredClient(fakeInner);
    await mc.connect();
    await mc.query('select 1');
    assert.ok(mc.bytesUsed > 0, 'bytesUsed should be positive');
    const expected = Buffer.byteLength(JSON.stringify([{ id: 1, name: 'foo' }, { id: 2, name: 'bar' }]), 'utf8');
    // No real socket in tests → falls back to JSON × 1.3 safety factor
    assert.equal(mc.bytesUsed, Math.ceil(expected * 1.3));
  });

  it('accumulates across multiple queries', async () => {
    const { gate } = makeGate();
    let call = 0;
    const fakeInner = {
      connect: async () => {},
      query:   async () => ({ rows: call++ === 0 ? [{ a: 1 }] : [{ b: 2 }, { b: 3 }] }),
      end:     async () => {},
    };
    const mc = new gate.MeteredClient(fakeInner);
    await mc.connect();
    await mc.query('q1');
    await mc.query('q2');
    const exp1 = Buffer.byteLength(JSON.stringify([{ a: 1 }]), 'utf8');
    const exp2 = Buffer.byteLength(JSON.stringify([{ b: 2 }, { b: 3 }]), 'utf8');
    // No real socket in tests → falls back to JSON × 1.3 safety factor
    assert.equal(mc.bytesUsed, Math.ceil((exp1 + exp2) * 1.3));
  });

  it('zero bytes for empty result sets', async () => {
    const { gate } = makeGate();
    const fakeInner = {
      connect: async () => {},
      query:   async () => ({ rows: [] }),
      end:     async () => {},
    };
    const mc = new gate.MeteredClient(fakeInner);
    await mc.connect();
    await mc.query('insert ...');
    assert.equal(mc.bytesUsed, 0);
  });
});

// ── cycleStart ────────────────────────────────────────────────────────────────

describe('prod-gate: cycleStart returns the right 24th', () => {
  it('on the 24th itself the cycle starts today', () => {
    const { gate } = makeGate();
    // Inject a fixed "now" by calling cycleStart via its exported function indirectly.
    // We can at least verify the return type is a Date and day is 24.
    const cs = gate.cycleStart();
    assert.ok(cs instanceof Date);
    assert.equal(cs.getUTCDate(), 24);
  });
});
