'use strict';
// Tests that scripts with destructive SQL statements cannot reach a production host.
// Each assertLocalServer() call must throw when given a non-loopback address.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// assertLocalServer from validation-db resolves the host via DNS and throws
// if any address is not loopback (127.x or ::1).
const { assertLocalServer } = require(path.join(__dirname, '..', 'supabase', 'dev', 'validation-db'));

// A mock lookup that returns a realistic non-loopback production address.
const prodLookup = async () => [{ address: '54.78.123.45', family: 4 }];

// A mock lookup that returns localhost.
const localLookup = async () => [{ address: '127.0.0.1', family: 4 }];

describe('prod-safety: assertLocalServer refuses non-loopback hosts', () => {
  it('throws for the production pooler hostname', async () => {
    await assert.rejects(
      () => assertLocalServer('aws-1-eu-west-1.pooler.supabase.com', prodLookup),
      /loopback|local/i,
    );
  });

  it('throws for a plain remote IP', async () => {
    await assert.rejects(
      () => assertLocalServer('54.78.123.45', prodLookup),
      /loopback|local/i,
    );
  });

  it('passes for localhost', async () => {
    await assert.doesNotReject(() => assertLocalServer('localhost', localLookup));
  });

  it('passes for 127.0.0.1', async () => {
    await assert.doesNotReject(() => assertLocalServer('127.0.0.1', localLookup));
  });
});

describe('prod-safety: scripts with destructive SQL require localhost guard', () => {
  // refresh-dummy-signals.js must refuse a non-local host (checked via its assertLocalServer call).
  // We verify that the module imports assertLocalServer from the right place.
  it('refresh-dummy-signals.js imports assertLocalServer', () => {
    const src = require('node:fs').readFileSync(
      path.join(__dirname, '..', 'supabase', 'dev', 'refresh-dummy-signals.js'),
      'utf8',
    );
    assert.match(src, /assertLocalServer/, 'refresh-dummy-signals.js must call assertLocalServer');
    assert.doesNotMatch(
      src,
      /aws-1-eu-west-1\.pooler\.supabase\.com/,
      'refresh-dummy-signals.js must not reference the production pooler as a default',
    );
  });

  // loadtest/run.js uses localScratchClient which calls assertLocalServer internally.
  it('loadtest/run.js uses localScratchClient (enforces localhost)', () => {
    const src = require('node:fs').readFileSync(
      path.join(__dirname, '..', 'scripts', 'loadtest', 'run.js'),
      'utf8',
    );
    assert.match(src, /localScratchClient/, 'loadtest/run.js must use localScratchClient');
  });

  // anonymize-test-db.js uses localScratchClient and also validates the DB name.
  it('anonymize-test-db.js uses localScratchClient (enforces localhost)', () => {
    const src = require('node:fs').readFileSync(
      path.join(__dirname, '..', 'supabase', 'dev', 'anonymize-test-db.js'),
      'utf8',
    );
    assert.match(src, /localScratchClient/, 'anonymize-test-db.js must use localScratchClient');
  });

  // restore-check.js uses localScratchClient.
  it('restore-check.js uses localScratchClient (enforces localhost)', () => {
    const src = require('node:fs').readFileSync(
      path.join(__dirname, '..', 'supabase', 'dev', 'restore-check.js'),
      'utf8',
    );
    assert.match(src, /localScratchClient/, 'restore-check.js must use localScratchClient');
  });

  // replay.js calls assertLocalServer explicitly.
  it('replay.js calls assertLocalServer (enforces localhost)', () => {
    const src = require('node:fs').readFileSync(
      path.join(__dirname, '..', 'supabase', 'dev', 'replay.js'),
      'utf8',
    );
    assert.match(src, /assertLocalServer/, 'replay.js must call assertLocalServer');
  });
});
