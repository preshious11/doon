'use strict';
// Static enforcement: every script that opens a production DB connection MUST
//   1. require prod-gate.js
//   2. call check(
//   3. call record(
//
// Local-only scripts (guarded by assertLocalServer / localScratchClient) are
// excluded from this list.  strict-entry-replay.js uses assertLocalServer()
// to refuse production connections, so it is exempt.
//
// To add a new production script: add it to PRODUCTION_SCRIPTS below.

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

const PRODUCTION_SCRIPTS = [
  'supabase/dev/backup.js',
  'supabase/dev/check-backups.js',
  'supabase/dev/compare.js',
  'supabase/dev/events.js',
  'supabase/dev/report-gemini.js',
  'supabase/dev/review.js',
  'supabase/dev/stats-proof.js',
  'supabase/dev/status.js',
  'supabase/dev/verify-twelvedata.js',
  'supabase/dev/apply-migration.js',
];

for (const rel of PRODUCTION_SCRIPTS) {
  const file = path.join(ROOT, rel);
  const src  = fs.readFileSync(file, 'utf8');

  describe(`gate-mandatory: ${rel}`, () => {
    it('imports prod-gate.js', () => {
      assert.ok(
        src.includes("require('./prod-gate")   ||
        src.includes('require("./prod-gate')   ||
        src.includes("require('../dev/prod-gate") ||
        src.includes('require("../dev/prod-gate'),
        `${rel} must require prod-gate.js`,
      );
    });

    it('calls check(', () => {
      assert.ok(
        src.includes('check(') || src.includes('gate.check('),
        `${rel} must call check() before opening a production connection`,
      );
    });

    it('calls record(', () => {
      assert.ok(
        src.includes('record(') || src.includes('gate.record('),
        `${rel} must call record() after the production connection closes`,
      );
    });
  });
}
