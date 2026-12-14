const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const tls = require('node:tls');
const { assertLocalServer, resolveValidationDb, validationSession } = require('../supabase/dev/validation-db');
const { runReplay, runFixtureChild } = require('../supabase/dev/replay');
const { runBatch3 } = require('../supabase/dev/verify-batch3');
const { DatabaseError } = require('pg');
const { runValidationTests } = require('../supabase/tests/run');
const { MAX_DIAGNOSTIC_BYTES, parseFixtureDiagnostics, discoverFixtureCases, fixtureFiles, allFixtureFiles,
  adminFixtureFiles, verifyFixtureSource, actsAsAppUser } = require('../supabase/dev/fixture-diagnostics');

const approval = {
  host: 'localhost', port: 5432, fixtureRole: 'doon_fixture',
  replayRole: 'doon_replay', migrationRole: 'doon_migrations', markerOwner: 'doon_identity_owner',
  identity: 'ccdb1984-fc99-47c0-989b-91c041122e14',
  fingerprint256: Array(32).fill('AB').join(':'),
};
const credentials = {
  DOON_TEST_DB_APPROVAL_FILE: 'approval-fixture.json',
  DOON_TEST_DB_PASSWORD: 'fixture-only-test-password',
  DOON_TEST_DB_REPLAY_PASSWORD: 'replay-only-test-password',
  DOON_TEST_DB_MIGRATION_PASSWORD: 'migration-only-test-password',
};
const runnerEnv = { ...credentials, DOON_TEST_DB_NAME: 'doon_test' };
const readApproval = (changes = {}) => () => JSON.stringify({ ...approval, ...changes });
const fixtureTotal = [...fixtureFiles.values()].reduce((sum, count) => sum + count, 0);
const readFixtureSource = (file) => fs.readFileSync(path.join(__dirname, '..', 'supabase', 'tests', file), 'utf8');
const firstFixtureCase = discoverFixtureCases(readFixtureSource('01_candles.sql'))[0];
const summary = (counts = {}) => JSON.stringify({ phase: 'fixture_coverage', discoveredFiles: fixtureFiles.size,
  discoveredCases: fixtureTotal, executedCases: fixtureTotal, passedCases: fixtureTotal, failedCases: 0,
  unexecutedCases: 0, ...counts });
const unsafeSql = /(?:create database|drop database|alter database|pg_terminate_backend)/i;
const fixtureAccess = {
  fixtureRestricted: true, fixtureCalendarScoped: true, fixtureFactsScoped: true, appCalendarPrivate: true,
  fixtureSignalOverrideScoped: true,
};

function harness({ editIdentity, onConnect, onQuery, onEnd } = {}) {
  const events = [];
  const logs = [];
  const coverage = [];
  const databases = new Map();
  let nextOid = 200;
  class Client extends EventEmitter {
    constructor(connection) {
      super();
      this.connectionOptions = connection;
      this.closed = false;
      events.push(['client', connection.database, connection.user]);
    }

    async connect() {
      events.push(['connect', this.connectionOptions.database]);
      await onConnect?.();
    }

    async query(sql, params) {
      const db = this.connectionOptions.database;
      events.push(['sql', db, sql, this.connectionOptions.user]);
      const custom = await onQuery?.call(this, sql, params, db, databases, this.connectionOptions.user);
      if (custom) return custom;
      if (sql.includes('as "markerOwner"')) {
        const row = { database: db, role: this.connectionOptions.user, login: this.connectionOptions.user,
          oid: databases.get(db)?.oid ?? '100', owner: approval.replayRole,
          marker: 'doon-validation:' + approval.identity, markerOwner: approval.markerOwner,
          markerOwnerNoLogin: true, rolesRestricted: true };
        return { rows: [editIdentity ? editIdentity(row, db) : row] };
      }
      if (sql.includes('as "fixtureRestricted"')) return { rows: [fixtureAccess] };
      if (sql.includes('as "ownersRestricted"')) return { rows: [{ ownersRestricted: true }] };
      if (sql.includes('with recursive targets')) return { rows: [{ statement: 'grant truncate on signals to doon_fixture' }] };
      if (sql.includes('pg_try_advisory_lock')) return { rows: [{ locked: true }] };
      if (sql.includes('where datname = $1')) return { rows: [databases.get(params[0])].filter(Boolean) };
      const created = /^create database (\w+)/.exec(sql);
      if (created) {
        if (databases.has(created[1])) throw new Error('pre-existing database');
        databases.set(created[1], { oid: String(nextOid++), owner: approval.replayRole });
      }
      const renamed = /^alter database (\w+) rename to (\w+)/.exec(sql);
      if (renamed) {
        databases.set(renamed[2], databases.get(renamed[1]));
        databases.delete(renamed[1]);
      }
      const dropped = /^drop database (\w+)/.exec(sql);
      if (dropped) databases.delete(dropped[1]);
      if (sql.includes('as "realVault"')) return { rows: [{ realVault: true }] };
      return { command: 'DO', rows: [] };
    }

    async end() {
      events.push(['end', this.connectionOptions.database]);
      this.closed = true;
      await onEnd?.(this.connectionOptions.database, this.connectionOptions.user);
    }
  }

  const opts = {
    Client, log: (message) => logs.push(message), errorLog: (message) => logs.push(message),
    coverageLog: (message) => coverage.push(JSON.parse(message)),
    readFile(file) {
      if (file === credentials.DOON_TEST_DB_APPROVAL_FILE) return readApproval()();
      const name = path.basename(file);
      return allFixtureFiles.has(name) ? readFixtureSource(name) : 'select migration_case';
    },
    listFiles: (dir) => dir.endsWith('tests') ? [...allFixtureFiles.keys()] : ['01_migration.sql'],
    runFixtures: async () => true,
  };
  return { opts, events, logs, coverage, databases, statements: () => events.filter(([event]) => event === 'sql').map((entry) => entry[2]) };
}

const batch3Signal = { id: '00000000-0000-4000-8000-000000000001', entry_price: 100, stop_loss: 97 };
const batch3LevelsMessage = "A published signal's direction, timeframe, entry, stop and targets cannot be changed";

function batch3Denial(message, where, routine) {
  return Object.assign(new DatabaseError(message, 0, 'error'), { code: '42501', where, routine });
}

function batch3Harness({ query, onConnect, onEnd, fixtureResult = true } = {}) {
  const records = [];
  const sessions = new WeakMap();
  let fixtureRuns = 0;
  let adminRuns = 0;
  const h = harness({
    onConnect, onEnd,
    onQuery(sql, params, db, databases, role) {
      const custom = query?.(sql, params, db, databases, role);
      if (custom) return custom;
      if (sql.includes('to_jsonb(d) as entry')) return { rows: [{ entry: [...databases] }] };
      if (role !== approval.fixtureRole) return;
      if (sql.includes('as trusted')) return { rows: [{ trusted: true }] };
      if (sql.includes('as restricted')) return { rows: [{ restricted: true }] };
      if (sql.includes('as expected')) return { rows: [{ expected: true }] };
      if (sql.startsWith('select pg_catalog.set_config')) return { rows: [{ setting: params[0] }] };
      if (sql.endsWith('as allowed')) return { rows: [{ allowed: false }] };
      if (sql.includes('insert into public.signals')) {
        sessions.set(this, batch3Signal);
        return { rows: [{ id: batch3Signal.id }] };
      }
      if (sql.includes('to_jsonb(s)')) {
        assert.deepEqual(params, [batch3Signal.id]);
        return { rows: [{ signal: sessions.get(this) ?? null, audits: 0 }] };
      }
      if (sql === 'rollback') {
        sessions.delete(this);
        return { command: 'ROLLBACK' };
      }
      if (sql.startsWith('rollback to savepoint')) return { command: 'ROLLBACK' };
      if (sql.includes("set status = 'tp1_hit'")) {
        assert.deepEqual(params, [batch3Signal.id]);
        return { rows: [{ status: 'tp1_hit', highest_tp: 1 }] };
      }
      if (sql.includes('set entry_price = 101')) {
        assert.deepEqual(params, [batch3Signal.id]);
        throw batch3Denial(batch3LevelsMessage, 'PL/pgSQL function guard_signal_levels() line 5 at RAISE');
      }
      if (sql === 'select public.signal_override_open()') {
        throw batch3Denial('permission denied for function signal_override_open', undefined, 'aclcheck_error');
      }
      const definer = /^select public\.(audited_signal_(change|delete|result_change))\(/.exec(sql);
      if (definer) {
        assert.equal(params[0], batch3Signal.id);
        const [, name, action] = definer;
        const guard = {
          change: ['guard_signal_levels', batch3LevelsMessage],
          delete: ['guard_signal_delete', 'Signals and their events are never deleted'],
          result_change: ['guard_closed_signal', 'A closed signal cannot be reopened or have its result changed'],
        }[action];
        const signature = action === 'delete' ? 'uuid,text,text' : 'uuid,jsonb,text,text';
        throw batch3Denial(guard[1], `PL/pgSQL function ${guard[0]}() line 5 at RAISE\n`
          + `SQL statement "private synthetic row"\nPL/pgSQL function ${name}(${signature}) line 8 at SQL statement`);
      }
    },
  });
  const run = (overrides) => runBatch3({
    ...h.opts, env: credentials, emit: (record) => records.push(record),
    runFixtures: async ({ database, oid, runner }) => {
      if (runner === 'admin') {
        ++adminRuns;
        return fixtureResult;
      }
      ++fixtureRuns;
      assert.equal(oid, h.databases.get(database)?.oid);
      assert.equal(h.events.at(-1)[0], 'end');
      return fixtureResult;
    },
    ...overrides,
  });
  return { ...h, run, records, fixtureRuns: () => fixtureRuns, adminRuns: () => adminRuns };
}

test('Batch 3 verifies every control, closes probe sessions before fixtures and compares clean catalogs', async () => {
  const h = batch3Harness();
  assert.equal(await h.run(), 0);
  assert.equal(h.fixtureRuns(), 1);
  assert.equal(h.adminRuns(), 1);
  assert.equal(h.databases.size, 0);
  for (const id of ['admin_fixture_suite', 'fixture_predicate_off', 'fixture_predicate_on', 'permitted_update', 'levels_guard_off',
    'levels_guard_on', 'authenticated_acl', 'anon_acl', 'audited_change_guard', 'audited_delete_guard',
    'audited_result_guard', 'fixture_suite', 'catalog_before', 'catalog_after', 'batch3_verification']) {
    assert.equal(h.records.filter((record) => record.id === id && record.status === 'pass').length, 1, id);
  }
  assert.ok(!h.statements().some((sql) => /^set local search_path.*doon_fixture_helpers/.test(sql)));
  assert.ok(h.statements().some((sql) => /has_schema_privilege\(roles\.role_name, schemas\.schema_name, 'CREATE'\)/.test(sql)));
  assert.ok(h.statements().some((sql) => /p\.prosecdef and p\.proowner/.test(sql)));
  assert.doesNotMatch(JSON.stringify(h.records), /private synthetic row|PL\/pgSQL|doon_replay_|00000000/);
});

test('Batch 3 fails closed on predicate, cardinality, guard provenance, schema and rollback mismatches', async () => {
  const cases = [
    ['fixture_predicate_off', /as allowed$/, { rows: [{ allowed: true }] }],
    ['permitted_update', /set status = 'tp1_hit'/, { rows: [] }],
    ['permitted_update', /set status = 'tp1_hit'/, { rows: Array(2).fill({ status: 'tp1_hit', highest_tp: 1 }) }],
    ['levels_guard_off', /set entry_price = 101/, { rows: [{ id: batch3Signal.id }] }],
    ['levels_guard_off', /set entry_price = 101/, batch3Denial('incorrect rejection')],
    ['levels_guard_off', /set entry_price = 101/, batch3Denial('permission denied for function signal_override_open')],
    ['levels_guard_off', /set entry_price = 101/, batch3Denial(batch3LevelsMessage, 'wrong frame')],
    ['levels_guard_off', /^rollback to savepoint/, { command: 'SELECT' }],
    ['audited_change_guard', /^select public\.audited_signal_change/, batch3Denial(batch3LevelsMessage,
      'PL/pgSQL function guard_signal_levels() line 5 at RAISE')],
    ['audited_change_guard', /as expected/, { rows: [{ expected: false }] }],
    ['trusted_search_path', /as trusted/, { rows: [{ trusted: false }] }],
  ];
  for (const [id, pattern, result] of cases) {
    const h = batch3Harness({ query(sql, _params, _db, _databases, role) {
      if (role !== approval.fixtureRole || !pattern.test(sql)) return;
      if (result instanceof Error) throw result;
      return result;
    } });
    assert.equal(await h.run(), 1, String(pattern));
    assert.equal(h.fixtureRuns(), 0);
    assert.equal(h.databases.size, 0);
    assert.ok(h.records.some((record) => record.id === id && record.status === 'fail'), id);
    assert.doesNotMatch(JSON.stringify(h.records), /incorrect rejection|wrong frame|permission denied/);
  }
});

test('Batch 3 detects unexpected audit rows after savepoint rollback and residual signal after transaction rollback', async () => {
  for (const phase of ['savepoint', 'transaction']) {
    let rollback;
    const h = batch3Harness({ query(sql, _params, _db, _databases, role) {
      if (role !== approval.fixtureRole) return;
      if (sql.startsWith('rollback')) rollback = sql;
      if (!sql.includes('to_jsonb(s)')) return;
      if (phase === 'savepoint' && rollback?.startsWith('rollback to')) {
        return { rows: [{ signal: batch3Signal, audits: 1 }] };
      }
      if (phase === 'transaction' && rollback === 'rollback') {
        return { rows: [{ signal: batch3Signal, audits: 0 }] };
      }
    } });
    assert.equal(await h.run(), 1);
    assert.equal(h.fixtureRuns(), 0);
    assert.equal(h.databases.size, 0);
    assert.ok(h.records.some(({ id, status }) => status === 'fail'
      && id === (phase === 'savepoint' ? 'levels_guard_off' : 'transaction_rollback')));
  }
});

test('Batch 3 keeps failure and interruption status and checks cleanup without disclosing errors', async () => {
  const secretError = Object.assign(new Error(credentials.DOON_TEST_DB_PASSWORD), { code: 'ABCDE' });
  const controller = new AbortController();
  const scenarios = [
    [{ onConnect: () => { throw secretError; } }, {}, 'connection', 1, 0],
    [{ onEnd(db) { if (db !== 'doon_validation_admin') throw secretError; } }, {}, 'scratch_replay', 1, 0],
    [{ onEnd(_db, role) { if (role === approval.fixtureRole) throw secretError; } }, {}, 'session_close', 1, 0],
    [{ fixtureResult: false }, {}, 'fixture_suite', 1, 1],
    [{ query(sql) { if (sql.startsWith('drop database')) throw secretError; } }, {}, 'catalog_after', 1, 1],
    [{ query(sql) { if (sql.endsWith('as allowed')) controller.abort(); } },
      { signal: controller.signal }, 'scratch_replay', 130, 0],
  ];
  for (const [options, overrides, failed, status, fixtureRuns] of scenarios) {
    const h = batch3Harness(options);
    assert.equal(await h.run(overrides), status);
    assert.equal(h.fixtureRuns(), fixtureRuns);
    assert.ok(h.records.some((record) => record.id === failed && record.status === 'fail'));
    assert.deepEqual(h.records.at(-1), { id: 'batch3_verification', status: 'fail' });
    assert.equal(h.databases.size, failed === 'catalog_after' ? 1 : 0);
    assert.doesNotMatch(JSON.stringify(h.records), /fixture-only-test-password|ABCDE/);
  }
});

test('both entry points reject missing, production, conflicting and plaintext configuration before client creation', async () => {
  for (const [env, readFile] of [
    [{}, readApproval()],
    [credentials, readApproval({ host: 'db.etiqisoxcvfiokptdfyd.supabase.co' })],
    [credentials, readApproval({ host: 'aws-1-eu-west-1.pooler.supabase.com' })],
    [credentials, readApproval({ fixtureRole: 'postgres' })],
    [credentials, readApproval({ replayRole: approval.fixtureRole })],
    [credentials, readApproval({ migrationRole: approval.replayRole })],
    [credentials, readApproval({ host: 'postgres://validation.example' })],
    [credentials, readApproval({ host: '0x7f000001' })],
    [credentials, readApproval({ fingerprint256: '' })],
    [{ ...credentials, DOON_TEST_DB_MODE: 'local-disposable' }, readApproval({ host: 'localhost' })],
    [{ ...credentials, NODE_TLS_REJECT_UNAUTHORIZED: '0' }, readApproval()],
    [{ ...credentials, PGSSLMODE: 'disable' }, readApproval()],
  ]) {
    const h = harness();
    const options = { ...h.opts, env, readFile };
    assert.equal(await runReplay(options), 1);
    assert.equal(await runValidationTests({ ...options, env: { ...env, DOON_TEST_DB_NAME: 'doon_test' } }), 1);
    assert.deepEqual(h.events, []);
  }
  const h = harness();
  assert.equal(await runReplay({ ...h.opts, env: { ...credentials, DOON_TEST_DB_NAME: 'doon_test' } }), 1);
  assert.equal(await runReplay({ ...h.opts, env: {
    ...credentials, DOON_TEST_DB_REPLAY_PASSWORD: credentials.DOON_TEST_DB_PASSWORD,
  } }), 1);
  assert.equal(await runReplay({ ...h.opts, env: {
    ...credentials, DOON_TEST_DB_MIGRATION_PASSWORD: credentials.DOON_TEST_DB_REPLAY_PASSWORD,
  } }), 1);
  assert.deepEqual(h.events, []);
});

test('approved TLS checks the chain option, exact hostname and pinned leaf, including loopback DNS', () => {
  const resolve = (changes, readFile = readApproval(changes)) => resolveValidationDb(runnerEnv, { readFile });
  const { fixture: { ssl }, admin } = resolve({ host: 'localhost' });
  assert.equal(admin, undefined);
  assert.equal(ssl.rejectUnauthorized, true);
  assert.equal(ssl.servername, 'localhost');
  const cert = { subjectaltname: 'DNS:localhost', fingerprint256: approval.fingerprint256 };
  assert.equal(ssl.checkServerIdentity('elsewhere.example', cert), undefined);
  assert.equal(ssl.checkServerIdentity('localhost', { ...cert, subjectaltname: 'DNS:elsewhere.example' }).code,
    'ERR_TLS_CERT_ALTNAME_INVALID');
  assert.match(ssl.checkServerIdentity('localhost', { ...cert, fingerprint256: 'wrong' }).message, /Unapproved/);
  const withCa = resolve({}, (file) => file === 'fixture-ca.pem' ? tls.rootCertificates[0]
    : readApproval({ caFile: 'fixture-ca.pem' })());
  assert.equal(withCa.fixture.ssl.ca, tls.rootCertificates[0]);
  assert.throws(() => resolve({ caFile: 'fixture-ca.pem' }), /approved validation CA/);
});

test('missing or unauthorized identity blocks fixture SQL and replay DDL', async () => {
  for (const changes of [
    { database: 'other' }, { role: 'other' }, { login: 'other' }, { marker: null },
    { markerOwner: approval.replayRole }, { markerOwnerNoLogin: false }, { rolesRestricted: false },
  ]) {
    const h = harness({ editIdentity: (row) => ({ ...row, ...changes }) });
    assert.equal(await runReplay({ ...h.opts, env: credentials }), 1);
    assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv }), 1);
    assert.equal(h.statements().length, 2);
    assert.ok(h.statements().every((sql) => /pg_catalog.pg_has_role/.test(sql) && !unsafeSql.test(sql)));
    assert.equal(h.events.filter(([event]) => event === 'end').length, 2);
  }
  const h = harness();
  assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv, expectedOid: '101' }), 1);
  assert.equal(h.statements().length, 1);
});

test('named replay never replaces an existing database, even when the owner matches', async () => {
  const h = harness();
  const existing = { oid: '123', owner: approval.replayRole };
  h.databases.set('doon_test', existing);
  assert.equal(await runReplay({ ...h.opts, env: credentials, argv: ['--name', 'doon_test'] }), 1);
  assert.equal(h.databases.get('doon_test'), existing);
  assert.equal(h.statements().some((sql) => unsafeSql.test(sql)), false);
});

test('concurrent replays use distinct generated names and only drop their own retired names', async () => {
  const h = harness();
  const unrelated = { oid: '999', owner: approval.replayRole };
  h.databases.set('doon_replay_unrelated', unrelated);
  const starts = [];
  const opts = { ...h.opts, env: credentials, runFixtures: async ({ database, oid }) => {
    starts.push({ database, oid });
    return true;
  } };
  assert.deepEqual(await Promise.all([runReplay(opts), runReplay(opts)]), [0, 0]);
  assert.equal(new Set(starts.map(({ database }) => database)).size, 2);
  assert.equal(new Set(starts.map(({ oid }) => oid)).size, 2);
  assert.equal(h.events.filter(([event, , role]) => event === 'client' && role === approval.replayRole).length, 4);
  assert.equal(h.events.filter(([event, , role]) => event === 'client' && role === approval.migrationRole).length, 2);
  assert.deepEqual([...h.databases], [['doon_replay_unrelated', unrelated]]);
  assert.equal(h.statements().filter((sql) => /^drop database doon_replay_retired_/.test(sql)).length, 2);
  assert.ok(!h.statements().some((sql) => /with \(force\)|pg_terminate_backend/.test(sql)));
});

test('cleanup refuses a replacement, including a changed retired OID after commit', async () => {
  for (const changeAt of ['fixture', 'retirement', 'after commit']) {
    const replacement = { oid: '999', owner: approval.replayRole };
    let committed = false;
    const h = harness({ onQuery: (sql, params, _db, databases) => {
      if (sql === 'commit') committed = true;
      if ((changeAt === 'retirement' || (changeAt === 'after commit' && committed)) && sql.includes('where datname = $1')
          && params[0].startsWith('doon_replay_retired_') && databases.has(params[0])) {
        return { rows: [replacement] };
      }
    } });
    assert.equal(await runReplay({ ...h.opts, env: credentials, runFixtures: async ({ database }) => {
      if (changeAt === 'fixture') h.databases.set(database, replacement);
      return false;
    } }), 1);
    assert.ok(h.logs.some((message) => /Owner review/.test(message)));
    assert.ok(!h.statements().some((sql) => /^drop database|pg_terminate_backend/.test(sql)));
    if (changeAt === 'fixture') assert.ok([...h.databases.values()].includes(replacement));
    else if (changeAt === 'retirement') assert.ok(h.statements().includes('rollback'));
  }
});

test('fixture failure rolls back and raw SQL errors and notices cannot disclose credentials', async () => {
  const h = harness({ onQuery(sql) {
    if (sql === firstFixtureCase) {
      this.emit('notice', { message: 'SKIPPED ' + credentials.DOON_TEST_DB_PASSWORD });
      throw new Error(credentials.DOON_TEST_DB_PASSWORD);
    }
  } });
  assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv }), 1);
  assert.ok(h.statements().includes('rollback'));
  assert.equal(h.events.filter(([event]) => event === 'end').length, 1);
  assert.doesNotMatch(h.logs.join(' '), /fixture-only-test-password/);
});

test('fixture interruption closes once without queueing rollback on a closing session', async () => {
  const controller = new AbortController();
  const h = harness({ onQuery: (sql) => {
    if (sql === firstFixtureCase) controller.abort();
  } });
  assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv, signal: controller.signal }), 130);
  assert.equal(h.events.filter(([event]) => event === 'end').length, 1);
  assert.ok(!h.statements().includes('rollback'));
  assert.equal(h.logs.filter((line) => line === '{"phase":"operator_interruption"}').length, 1);
});

test('handled interruption cleans up owned scratch and ambiguous failures report resources without dropping', async () => {
  const h = harness();
  const controller = new AbortController();
  assert.equal(await runReplay({ ...h.opts, env: credentials, signal: controller.signal, runFixtures: async () => {
    controller.abort();
    throw new Error(credentials.DOON_TEST_DB_REPLAY_PASSWORD);
  } }), 130);
  assert.equal(h.databases.size, 0);
  assert.equal(h.logs.at(-1), 'Replay interrupted.');
  assert.doesNotMatch(h.logs.join(' '), /replay-only-test-password/);

  const unknown = harness({ onQuery: (sql) => {
    if (sql.startsWith('create database')) throw new Error(credentials.DOON_TEST_DB_REPLAY_PASSWORD);
  } });
  assert.equal(await runReplay({ ...unknown.opts, env: credentials }), 1);
  assert.ok(unknown.logs.some((message) => /outcome or ownership is uncertain/.test(message)));
  assert.ok(!unknown.statements().some((sql) => /^drop database/.test(sql)));
  assert.doesNotMatch(unknown.logs.join(' '), /replay-only-test-password/);
});

test('shutdown is idempotent and a failed close is reported without raw diagnostics', async () => {
  const h = harness({ onEnd: () => { throw new Error(credentials.DOON_TEST_DB_PASSWORD); } });
  const session = validationSession(h.opts.Client, { database: 'fixture' });
  assert.equal(session.close(), session.close());
  assert.equal(await session.close(), false);
  assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv }), 1);
  assert.ok(h.logs.includes('{"phase":"session_shutdown"}'));
  assert.doesNotMatch(h.logs.join(' '), /fixture-only-test-password/);
});

test('successful keep commits retention only after control shutdown', async () => {
  let release;
  let closing;
  const shutdown = new Promise((resolve) => { release = resolve; });
  const closingStarted = new Promise((resolve) => { closing = resolve; });
  const h = harness({ onEnd(db) {
    if (db !== 'doon_validation_admin') return;
    closing();
    return shutdown;
  } });
  const replay = runReplay({ ...h.opts, env: credentials, argv: ['--keep'] });
  await closingStarted;
  assert.ok(!h.logs.some((line) => line.startsWith('Scratch database retained:')));
  release();
  assert.equal(await replay, 0);
  assert.equal(h.databases.size, 1);
  assert.match(h.logs.at(-1), /^Scratch database retained:/);
});

test('keep cleanup reconnects after an admin end callback abort or failed shutdown', async () => {
  for (const mode of ['abort', 'failed shutdown']) {
    const controller = new AbortController();
    let closes = 0;
    const h = harness({ onEnd(db) {
      if (db !== 'doon_validation_admin' || ++closes !== 1) return;
      if (mode === 'abort') controller.abort();
      else throw new Error(credentials.DOON_TEST_DB_REPLAY_PASSWORD);
    } });
    assert.equal(await runReplay({ ...h.opts, env: credentials, argv: ['--keep'], signal: controller.signal }),
      mode === 'abort' ? 130 : 1);
    assert.equal(h.databases.size, 0);
    assert.equal(closes, 2);
    assert.ok(!h.logs.some((line) => line.startsWith('Scratch database retained:')));
    const firstClose = h.events.findIndex(([kind, db]) => kind === 'end' && db === 'doon_validation_admin');
    const afterClose = h.events.slice(firstClose + 1).filter(([kind]) => kind === 'sql').map(([, , sql]) => sql);
    assert.match(afterClose[0], /as "markerOwner"/);
    assert.match(afterClose[1], /pg_try_advisory_lock/);
    assert.match(afterClose[2], /^begin$/);
    assert.ok(afterClose.some((sql) => /^drop database doon_replay_retired_/.test(sql)));
    assert.ok(!afterClose.some((sql) => /with \(force\)|pg_terminate_backend/i.test(sql)));
    assert.doesNotMatch(h.logs.join(' '), /replay-only-test-password/);
    if (mode === 'abort') assert.equal(h.logs.at(-1), 'Replay interrupted.');
    else assert.ok(h.logs.includes('Replay control session did not close cleanly.'));
  }
});

test('interruption during asynchronous cleanup shutdown preserves cleanup and exits 130', async () => {
  const controller = new AbortController();
  const h = harness({ async onEnd(db) {
    if (db === 'doon_validation_admin') {
      await Promise.resolve();
      controller.abort();
    }
  } });
  assert.equal(await runReplay({ ...h.opts, env: credentials, signal: controller.signal }), 130);
  assert.equal(h.databases.size, 0);
  assert.equal(h.logs.at(-1), 'Replay interrupted.');
});

test('late interruption reports uncertainty and refuses cleanup after control identity, lock, or scratch identity changes', async () => {
  for (const mismatch of ['control OID', 'lock', 'scratch OID', 'scratch owner']) {
    const controller = new AbortController();
    const h = harness({
      editIdentity: (row, db) => controller.signal.aborted && db === 'doon_validation_admin' && mismatch === 'control OID'
        ? { ...row, oid: '999' } : row,
      onQuery(sql) {
        if (controller.signal.aborted && mismatch === 'lock' && sql.includes('pg_try_advisory_lock')) {
          return { rows: [{ locked: false }] };
        }
      },
      onEnd(db) {
        if (db !== 'doon_validation_admin' || controller.signal.aborted) return;
        const [[name, identity]] = h.databases;
        if (mismatch === 'scratch OID') h.databases.set(name, { ...identity, oid: '999' });
        if (mismatch === 'scratch owner') h.databases.set(name, { ...identity, owner: 'unrelated' });
        controller.abort();
      },
    });
    assert.equal(await runReplay({ ...h.opts, env: credentials, argv: ['--keep'], signal: controller.signal }), 130);
    assert.equal(h.databases.size, 1, mismatch);
    const [name] = h.databases.keys();
    assert.ok(h.logs.some((line) => line.startsWith('Cleanup could not confirm removal. Owner review required for ' + name)));
    assert.ok(!h.statements().some((sql) => /^drop database| rename to doon_replay_retired_/.test(sql)));
    assert.equal(h.logs.at(-1), 'Replay interrupted.');
  }
});

test('fixture subprocess gets only the approved path, fixture credentials and scratch identity', async () => {
  const env = { ...credentials, NODE_OPTIONS: 'unapproved', SUPABASE_DB_PASSWORD: 'unrelated-fixture' };
  const child = new EventEmitter();
  child.stderr = new PassThrough();
  const promise = runFixtureChild({ env, database: 'doon_test', oid: '123', spawnChild: (_program, args, options) => {
    assert.deepEqual(args.slice(-2), ['123', '--replay']);
    assert.deepEqual(options.env, {
      DOON_TEST_DB_APPROVAL_FILE: credentials.DOON_TEST_DB_APPROVAL_FILE,
      DOON_TEST_DB_PASSWORD: credentials.DOON_TEST_DB_PASSWORD,
      DOON_TEST_DB_NAME: 'doon_test',
    });
    assert.deepEqual(options.stdio, ['ignore', 'ignore', 'pipe']);
    return child;
  } });
  child.stderr.end(JSON.stringify({ phase: 'fixture_coverage', discoveredFiles: fixtureFiles.size,
    discoveredCases: fixtureTotal, executedCases: fixtureTotal, passedCases: fixtureTotal, failedCases: 0,
    unexecutedCases: 0 }) + '\n');
  child.emit('close', 0);
  assert.equal(await promise, true);
});

test('migration statements and fixture grants execute under the separate migration login', async () => {
  const h = harness();
  assert.equal(await runReplay({ ...h.opts, env: credentials }), 0);
  const queries = h.events.filter(([kind]) => kind === 'sql');
  for (const query of ['create publication', 'select migration_case', 'as "ownersRestricted"', 'create schema doon_fixture_helpers']) {
    assert.ok(queries.some(([, , sql, role]) => sql.includes(query) && role === approval.migrationRole), query);
    assert.ok(!queries.some(([, , sql, role]) => sql.includes(query) && role === approval.replayRole), query);
  }
  assert.ok(queries.some(([, , sql]) => sql.includes('revoke all on database') && sql.includes('grant connect, create')));
  assert.ok(!queries.some(([, , sql]) => /grant execute on all|grant create on schema public to "doon_fixture"|grant temp/i.test(sql)));
});

test('scratch grants use only approved columns, exact routine signatures and the fixture recipient', async () => {
  const h = harness();
  assert.equal(await runReplay({ ...h.opts, env: credentials }), 0);
  const queries = h.events.filter(([kind]) => kind === 'sql');
  const [, database, sql, role] = queries.find(([, , statement]) => statement.includes('create schema doon_fixture_helpers'));
  assert.match(database, /^doon_replay_/);
  assert.equal(role, approval.migrationRole);
  assert.deepEqual(sql.split(';').map((statement) => statement.trim())
    .filter((statement) => /us_market_|build_candidate_facts|timeframe_label|signal_override_open/.test(statement)), [
    'grant select (day) on table public.us_market_holidays to "doon_fixture"',
    'grant select (day, close_time) on table public.us_market_early_closes to "doon_fixture"',
    'grant execute on function public.build_candidate_facts(public.signal_candidates) to "doon_fixture"',
    'grant execute on function public.timeframe_label(public.timeframe) to "doon_fixture"',
    'grant execute on function public.signal_override_open() to "doon_fixture"',
  ]);
  assert.equal(queries.filter(([, , statement]) => /us_market_|build_candidate_facts|timeframe_label/.test(statement)).length, 2);
  assert.ok(!h.statements().some((statement) => /grant temp/i.test(statement)));
  assert.equal(h.statements().flatMap((statement) => statement.split(';'))
    .filter((statement) => /grant.*signal_override_open/.test(statement)).length, 1);
  const identity = queries.findIndex(([, target, statement, login]) =>
    target === database && login === approval.migrationRole && statement.includes('as "rolesRestricted"'));
  const ownership = queries.findIndex(([, , statement]) => statement.includes('as "ownersRestricted"'));
  const grants = queries.findIndex(([, , statement]) => statement === sql);
  const verification = queries.findIndex(([, , statement]) => statement.includes('as "fixtureSignalOverrideScoped"'));
  const fixtureConnect = queries.findIndex(([, , statement]) => statement.startsWith('grant connect on database'));
  assert.ok(identity >= 0 && identity < ownership && ownership < grants && grants < verification && verification < fixtureConnect);
  assert.match(queries[ownership][2], /to_regprocedure\('public\.signal_override_open\(\)'\)/);
  assert.match(queries[ownership][2], /p\.proowner = \$2::regrole and not p\.prosecdef and p\.proconfig is null/);
});

test('replay and fixture entry points fail closed when a scoped privilege check fails', async () => {
  for (const key of ['fixtureCalendarScoped', 'fixtureFactsScoped']) {
    const h = harness({ onQuery: (sql) => sql.includes('as "fixtureRestricted"')
      ? { rows: [{ ...fixtureAccess, [key]: false }] } : undefined });
    assert.equal(await runReplay({ ...h.opts, env: credentials, runFixtures: () => assert.fail('unexpected fixtures') }), 1);
    assert.equal(h.databases.size, 0);
    assert.ok(!h.statements().some((sql) => sql.startsWith('grant connect on database')));
    assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv }), 1);
    assert.ok(!h.statements().some((sql) => sql.includes('set local role authenticated')));
    const check = h.statements().find((sql) => sql.includes('as "fixtureFactsScoped"'));
    assert.match(check, /has_table_privilege\(\$1::name, c\.relation, 'SELECT'\)/);
    assert.match(check, /not pg_catalog\.has_column_privilege\(\$1::name, c\.relation, allowed\.column_name, 'SELECT'\)/);
    assert.match(check, /a\.attname <> all\(c\.allowed_columns\)/);
    assert.match(check, /not pg_catalog\.has_function_privilege\(\$1::name, signature, 'EXECUTE'\)/);
    for (const role of ['anon', 'authenticated']) {
      assert.ok(check.includes(`has_function_privilege('${role}'::name, signature, 'EXECUTE')`));
    }
  }
});

test('signal override ACL mismatch blocks replay CONNECT and standalone fixtures', async () => {
  for (const access of [false, null, undefined]) {
    const h = harness({ onQuery(sql, params) {
      if (!sql.includes('as "fixtureRestricted"')) return;
      assert.equal(params[0], approval.fixtureRole);
      assert.match(sql, /p\.oid = 'public\.signal_override_open\(\)'::regprocedure/);
      assert.match(sql, /where pg_catalog\.has_function_privilege\(\$1::name, g\.oid, 'EXECUTE'\)/);
      for (const role of ['anon', 'authenticated']) {
        assert.ok(sql.includes(`and not pg_catalog.has_function_privilege('${role}'::name, g.oid, 'EXECUTE')`));
      }
      assert.match(sql, /aclexplode\(coalesce\(g\.proacl, pg_catalog\.acldefault\('f', g\.proowner\)\)\)/);
      assert.match(sql, /acl\.grantee = 0 and acl\.privilege_type = 'EXECUTE'/);
      return { rows: [{ ...fixtureAccess, fixtureSignalOverrideScoped: access }] };
    } });
    assert.equal(await runReplay({ ...h.opts, env: credentials, runFixtures: () => assert.fail('unexpected fixtures') }), 1);
    assert.ok(h.logs.includes('Fixture signal override permissions did not match'));
    assert.equal(h.databases.size, 0);
    assert.ok(!h.statements().some((sql) => sql.startsWith('grant connect on database')));
    assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv }), 1);
    assert.ok(h.logs.includes('{"phase":"privilege_verification"}'));
    assert.ok(!h.statements().some((sql) => sql === firstFixtureCase));
  }
});

test('failure issuing the signal override grant blocks fixture access and cleans up scratch', async () => {
  const h = harness({ onQuery(sql) {
    if (sql.includes('grant execute on function public.signal_override_open()')) {
      throw new Error(credentials.DOON_TEST_DB_MIGRATION_PASSWORD);
    }
  } });
  assert.equal(await runReplay({ ...h.opts, env: credentials, runFixtures: () => assert.fail('unexpected fixtures') }), 1);
  assert.equal(h.databases.size, 0);
  assert.ok(!h.statements().some((sql) => sql.startsWith('grant connect on database')));
  assert.doesNotMatch(h.logs.join(' '), /migration-only-test-password/);
});

test('application calendar table or column reads, including inherited reads, block replay and fixtures', async () => {
  for (const role of ['anon', 'authenticated']) {
    for (const privilegeCheck of ['has_table_privilege', 'has_any_column_privilege']) {
      const h = harness({ onQuery(sql) {
        if (!sql.includes('as "fixtureRestricted"')) return;
        assert.match(sql, new RegExp(`\\b${privilegeCheck}\\(app\\.role_name, c\\.relation, 'SELECT'\\)`));
        assert.ok(sql.includes(`('${role}'::name)`));
        assert.match(sql, /as "appCalendarPrivate"/);
        // Simulate the server reporting effective access for this app role.
        return { rows: [{ ...fixtureAccess, appCalendarPrivate: false }] };
      } });
      assert.equal(await runReplay({ ...h.opts, env: credentials, runFixtures: () => assert.fail('unexpected fixtures') }), 1);
      assert.ok(h.logs.includes('Application calendar permissions did not match'));
      assert.equal(h.databases.size, 0);
      assert.ok(!h.statements().some((sql) => sql.startsWith('grant connect on database')));
      assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv }), 1);
      assert.ok(!h.statements().some((sql) => sql.includes('set local role authenticated')));
    }
  }
});

test('role checks reject unsafe memberships, inherited app permissions and migration administration', async () => {
  const h = harness({ editIdentity: (row) => ({ ...row, rolesRestricted: false }) });
  assert.equal(await runReplay({ ...h.opts, env: credentials }), 1);
  assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv }), 1);
  for (const sql of h.statements()) {
    assert.match(sql, /not \(f\.rolcreatedb or m\.rolcreatedb or m\.rolbypassrls/);
    assert.match(sql, /not pg_catalog\.pg_has_role\(f\.oid, app\.oid, 'USAGE'\)/);
    assert.match(sql, /am\.member in \(r\.oid, m\.oid, app\.oid\)/);
    assert.match(sql, /am\.roleid <> app\.oid or am\.admin_option/);
    assert.match(sql, /p\.rolsuper or p\.rolcreaterole or p\.rolreplication/);
    assert.ok(!unsafeSql.test(sql));
  }
});

test('migration-session identity mismatch blocks stand-ins, migrations and fixture connection', async () => {
  const h = harness({ editIdentity: (row) => row.login === approval.migrationRole ? { ...row, oid: '999' } : row });
  assert.equal(await runReplay({ ...h.opts, env: credentials, runFixtures: () => assert.fail('unexpected fixtures') }), 1);
  assert.ok(!h.statements().some((sql) => /create publication|select migration_case/.test(sql)));
  assert.equal(h.databases.size, 0);
});

test('unexpected migration object ownership prevents granting fixture access', async () => {
  const h = harness({ onQuery: (sql) => sql.includes('as "ownersRestricted"')
    ? { rows: [{ ownersRestricted: false }] } : undefined });
  assert.equal(await runReplay({ ...h.opts, env: credentials, runFixtures: () => assert.fail('unexpected fixtures') }), 1);
  assert.ok(!h.statements().some((sql) => /create schema doon_fixture_helpers|grant connect on database/.test(sql)));
  assert.equal(h.databases.size, 0);
});

test('denied named lock leaves all existing databases untouched', async () => {
  const h = harness({ onQuery: (sql) => sql.includes('pg_try_advisory_lock') ? { rows: [{ locked: false }] } : undefined });
  const unrelated = { oid: '300', owner: approval.replayRole };
  h.databases.set('doon_replay_other', unrelated);
  assert.equal(await runReplay({ ...h.opts, env: credentials, argv: ['--name', 'doon_test'] }), 1);
  assert.ok(!h.statements().some((sql) => unsafeSql.test(sql)));
  assert.equal(h.databases.get('doon_replay_other'), unrelated);
});

test('hung fixture child escalates termination and settles without a close event', async () => {
  const attempts = [];
  const child = new EventEmitter();
  child.stderr = new PassThrough();
  child.kill = (signal) => { attempts.push(signal); return true; };
  child.unref = () => attempts.push('unref');
  await assert.rejects(runFixtureChild({ env: credentials, database: 'doon_test', oid: '123',
    spawnChild: () => child, timeoutMs: 5, killGraceMs: 5 }), { message: 'Fixture child exceeded its deadline.' });
  assert.deepEqual(attempts, ['SIGTERM', 'SIGKILL', 'unref']);
});

test('fixture SQL is gated by schema permissions and actual application-role switching', async () => {
  const denied = harness({ onQuery: (sql) => sql.includes('as "fixtureRestricted"')
    ? { rows: [{ fixtureRestricted: false }] } : undefined });
  assert.equal(await runValidationTests({ ...denied.opts, env: runnerEnv }), 1);
  assert.ok(!denied.statements().some((sql) => sql.includes('set local role authenticated')));
  const h = harness({ onQuery: (sql) => {
    if (sql.includes('set local role authenticated')) throw new Error('app role SET permission denied');
  } });
  assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv }), 1);
  assert.ok(!h.statements().includes(firstFixtureCase));
});

test('fixture runner emits only phase, known file, case and PostgreSQL error codes', async () => {
  class DatabaseError extends Error {}
  const secret = credentials.DOON_TEST_DB_PASSWORD;
  const failure = (code) => Object.assign(new DatabaseError(secret), { code, detail: secret, stack: secret });
  const cases = [
    ['identity_verification', 'as "markerOwner"'],
    ['ownership_verification', 'as "ownersRestricted"'],
    ['privilege_verification', 'as "fixtureRestricted"'],
    ['role_switching', 'set local role authenticated'],
    ['assertion_setup', 'set plpgsql.check_asserts'],
    ['case_begin', /^begin$/],
    ['search_path', 'set local search_path'],
    ['fixture_sql', firstFixtureCase],
    ['rollback', /^rollback$/],
  ];
  for (const [phase, statement] of cases) {
    const h = harness({ onQuery(sql) {
      if (typeof statement === 'string' ? sql.includes(statement) : statement.test(sql)) throw failure('42501');
    } });
    assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv, DatabaseError }), 1, phase);
    const scope = ['case_begin', 'search_path', 'fixture_sql', 'rollback'].includes(phase)
      ? { file: '01_candles.sql', case: 1 } : {};
    assert.deepEqual(h.logs.filter((line) => line.startsWith('{')).map(JSON.parse),
      [{ phase, ...scope, sqlstate: '42501' }]);
    assert.ok(!h.logs.join(' ').includes(secret));
  }

  for (const code of ['42501\n', '42p01', '00000', secret]) {
    const h = harness({ onConnect: () => { throw failure(code); } });
    assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv, DatabaseError }), 1);
    assert.deepEqual(h.logs, ['{"phase":"connection"}']);
  }
  const h = harness({ onEnd: () => { throw failure('08006'); } });
  assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv, DatabaseError }), 1);
  assert.ok(h.logs.includes('{"phase":"session_shutdown","sqlstate":"08006"}'));
});

test('fixture configuration, discovery and read failures omit sensitive values', async () => {
  const secret = credentials.DOON_TEST_DB_PASSWORD;
  const configuration = harness();
  assert.equal(await runValidationTests({ ...configuration.opts, env: {} }), 1);
  assert.deepEqual(configuration.logs, ['{"phase":"configuration"}']);

  const discovery = harness();
  assert.equal(await runValidationTests({ ...discovery.opts, env: runnerEnv,
    listFiles: () => ['01_unknown.sql'] }), 1);
  assert.deepEqual(discovery.logs, ['{"phase":"fixture_discovery"}']);

  const read = harness();
  assert.equal(await runValidationTests({ ...read.opts, env: runnerEnv, readFile(file) {
    if (file.endsWith('01_candles.sql')) throw new Error(secret);
    return read.opts.readFile(file);
  } }), 1);
  assert.deepEqual(read.logs, ['{"phase":"fixture_read","file":"01_candles.sql"}', '{"phase":"fixture_discovery"}']);
});

function fixtureChild() {
  const child = new EventEmitter();
  child.stderr = new PassThrough();
  const logs = [];
  const options = { env: credentials, database: 'doon_test', oid: '123',
    spawnChild: () => child, errorLog: (line) => logs.push(line) };
  return { child, logs, options };
}

const fixtureRecord = '{"phase":"fixture_sql","file":"25_signal_immutability.sql","case":2,"sqlstate":"42501"}';

test('replay reconstructs validated child records from partial chunks', async () => {
  const { child, logs, options } = fixtureChild();
  const result = runFixtureChild(options);
  child.stderr.write(fixtureRecord.slice(0, 7));
  child.stderr.write(fixtureRecord.slice(7) + '\n{"phase":"session_');
  const coverage = summary({ passedCases: fixtureTotal - 1, failedCases: 1 });
  child.stderr.end('shutdown"}\n' + coverage + '\n');
  child.emit('close', 1);
  await assert.rejects(result, { message: 'Fixture child exited unsuccessfully.' });
  assert.deepEqual(logs, [fixtureRecord, '{"phase":"session_shutdown"}', coverage]);
});

test('replay rejects the entire batch for malformed, oversized or unexpected child output', async () => {
  const secret = credentials.DOON_TEST_DB_PASSWORD;
  for (const invalid of [
    '{"phase":', '{}\n', 'null\n', '\n', '{"phase":"unknown"}\n',
    '{"phase":"connection","phase":"connection"}\n',
    JSON.stringify({ phase: 'connection', message: secret }) + '\n',
    '{"phase":"connection","file":"01_candles.sql"}\n',
    fixtureRecord.replace('"case":2', '"case":0') + '\n',
    fixtureRecord.replace('"case":2', '"case":2.5') + '\n',
    fixtureRecord.replace('"case":2', '"case":7') + '\n',
    fixtureRecord + '\n',
    fixtureRecord.replace('42501', '08006') + '\n',
    '{"phase":"operator_interruption"}\n',
    fixtureRecord.replace('25_signal_immutability.sql', '../25_signal_immutability.sql') + '\n',
    fixtureRecord.replace('25_signal_immutability.sql', '01_unknown.sql') + '\n',
    fixtureRecord.replace('42501', '42p01') + '\n',
    fixtureRecord.replace('42501', '00000') + '\n',
    fixtureRecord.replace('42501', secret) + '\n',
    'postgres://user:' + secret + '@example.test/db\n',
    'x'.repeat(MAX_DIAGNOSTIC_BYTES),
  ]) {
    const { child, logs, options } = fixtureChild();
    const result = runFixtureChild(options);
    child.stderr.write(fixtureRecord + '\n');
    child.stderr.end(invalid);
    child.emit('close', 1);
    await assert.rejects(result, { message: 'Fixture child exited unsuccessfully.' });
    assert.deepEqual(logs, ['Fixture child diagnostics rejected.']);
  }

  const { child, logs, options } = fixtureChild();
  const result = runFixtureChild(options);
  child.stderr.end(fixtureRecord + '\n');
  child.emit('close', 0);
  assert.equal(await result, false);
  assert.deepEqual(logs, ['Fixture child diagnostics rejected.']);
});

test('diagnostic case bounds use the reviewed manifest', () => {
  assert.deepEqual(parseFixtureDiagnostics(fixtureRecord + '\n'), [JSON.parse(fixtureRecord)]);
  assert.equal(parseFixtureDiagnostics(fixtureRecord.replace('"case":2', '"case":7') + '\n'), null);
});

test('the complete fixture inventory includes both legacy suites and the search-path shadow probe', async () => {
  const h = harness();
  assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv }), 0);
  assert.deepEqual(h.coverage, [{ phase: 'fixture_coverage', discoveredFiles: fixtureFiles.size,
    discoveredCases: fixtureTotal, executedCases: fixtureTotal, passedCases: fixtureTotal,
    failedCases: 0, unexecutedCases: 0 }]);
  const statements = h.statements();
  const pathCommand = 'set local search_path to pg_catalog, public, extensions, pg_temp';
  assert.equal(statements.filter((sql) => sql === pathCommand).length, fixtureTotal);
  const privilegeCheck = statements.find((sql) => sql.includes('as "fixtureRestricted"'));
  assert.match(privilegeCheck, /pg_my_temp_schema\(\) = 0/);
  assert.match(privilegeCheck, /rolname in \(\$1, 'authenticated', 'anon'\)/);
  assert.match(privilegeCheck, /has_schema_privilege\(r\.oid, n\.oid, 'CREATE'\)/);
  for (const name of ['11_security_rls_and_rpcs.sql', '12_defense_in_depth.sql', '31_publish_gate.sql']) {
    for (const sql of discoverFixtureCases(readFixtureSource(name))) {
      const index = statements.indexOf(sql);
      assert.deepEqual(statements.slice(index - 2, index), ['begin', pathCommand]);
      assert.equal(statements[index + 1], 'rollback');
    }
  }
  const gate = readFixtureSource('31_publish_gate.sql');
  assert.doesNotMatch(gate, /(?<!\.)\bgate_fixture\(/);
  assert.match(gate, /assert doon_fixture_helpers\.results_metrics\(input\) = '\{"fixture_shadow":true\}'/);
  assert.match(gate, /assert results_metrics\(input\) is not distinct from public\.results_metrics\(input\)/);
});

test('missing files, unknown SQL files and missing or malformed cases block all execution', async () => {
  const files = [...fixtureFiles.keys()];
  const scenarios = [
    { listFiles: () => files.slice(1) },
    { listFiles: () => [...files, 'Unexpected-fixture.SQL'] },
    { source: '-- missing markers\nselect 1;' },
    { source: '-- test: only case\nselect 1;' },
    { source: 'select 1;\n' + readFixtureSource('01_candles.sql') },
    { source: '-- test: title\n-- missing SQL' },
    { source: '-- test: title\n/* missing SQL */;' },
    { source: '-- test: title\nbegin;\nselect 1;\nrollback;' },
    { source: '-- test: title\nselect 1; /* separator */ COMMIT AND CHAIN;' },
  ];
  for (const { listFiles, source } of scenarios) {
    const h = harness();
    assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv, listFiles: listFiles ?? h.opts.listFiles,
      readFile: (file) => source && file.endsWith('01_candles.sql') ? source : h.opts.readFile(file) }), 1);
    assert.ok(h.logs.includes('{"phase":"fixture_discovery"}'));
    assert.ok(!h.logs.some((line) => line.includes('Unexpected-fixture')));
    assert.equal(h.coverage[0].executedCases, 0);
    assert.equal(h.coverage[0].unexecutedCases, h.coverage[0].discoveredCases);
    assert.ok(!h.statements().includes('begin'));
  }
});

test('fixture scanning handles nested comments, marked text inside quotes and PL/pgSQL blocks', () => {
  const source = [
    '/* preamble /* nested */ still a comment */',
    '-- test: valid PL/pgSQL',
    'do $body$',
    'begin',
    '  perform $inner$',
    '-- test: a marker inside a dollar quote',
    '  $inner$;',
    'end $body$;',
    'select E\'escaped\\\' quote\', \'quoted; COMMIT\', "quoted "" identifier";',
    '-- test: second case',
    "select 'first line",
    '-- test: a marker inside a quoted string',
    "last line';",
  ].join('\n');
  const cases = discoverFixtureCases(source);
  assert.equal(cases.length, 2);
  assert.match(cases[0], /end \$body\$;/);
  assert.match(cases[1], /marker inside a quoted string/);
  for (const sql of ['', ' \n;', '/* outer /* nested */ outer */;', "select 'unterminated",
    'do $tag$ begin end;', '/* unterminated', 'select 1; /* inner /* comment */ */ commit;']) {
    assert.throws(() => discoverFixtureCases('-- test: malformed\n' + sql));
  }
});

test('duplicate bodies and same-count replacements fail before any fixture SQL', async () => {
  const file = '01_candles.sql';
  const original = readFixtureSource(file).replace(/\r\n/g, '\n');
  const [first, second] = discoverFixtureCases(original);
  const cases = [
    [original.replace(second, () => first + '\n'), /Duplicate SQL fixture body/],
    [original.replace(second, () => '/* outer /* inner */ outer */\n'), /Empty SQL fixture case/],
    [original.replace(second, () => 'select 12345;\n'), /differs from reviewed manifest/],
  ];
  for (const [source, expected] of cases) {
    assert.throws(() => verifyFixtureSource(file, source), expected);
    const h = harness();
    assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv,
      readFile: (name) => path.basename(name) === file ? source : h.opts.readFile(name) }), 1);
    assert.equal(h.coverage[0].executedCases, 0);
    assert.ok(!h.statements().includes(first));
  }
  assert.equal(verifyFixtureSource(file, original.replace(/\r?\n/g, '\r\n')).length, fixtureFiles.get(file));
});

test('an empty PostgreSQL result or a multi-statement result with an empty command fails the case', async () => {
  for (const result of [{ command: null, rows: [] }, [], [{ command: 'DO' }, { command: null }]]) {
    const h = harness({ onQuery: (sql) => sql === firstFixtureCase ? result : undefined });
    assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv }), 1);
    assert.ok(h.logs.includes('{"phase":"fixture_sql","file":"01_candles.sql","case":1}'));
    assert.equal(h.coverage[0].failedCases, 1);
  }
});

test('Vault coverage uses extension membership and fails with no notice delivery', async () => {
  const sqlCase = discoverFixtureCases(readFixtureSource('16_security.sql'))[2];
  assert.doesNotMatch(sqlCase, /raise notice/i);
  assert.match(sqlCase, /get_secret\('service_role_key'\) is not null/);
  assert.match(sqlCase, /get_secret\('twelvedata_api_key'\) is not null/);
  for (const [value, status] of [[false, 1], [true, 0], ['false', 1]]) {
    const h = harness({ onQuery(sql) {
      if (!sql.includes('as "realVault"')) return;
      assert.match(sql, /e\.extname = 'supabase_vault' and d\.deptype = 'e'/);
      assert.match(sql, /n\.nspname = 'vault' and c\.relname = 'decrypted_secrets'/);
      return { rows: [{ realVault: value }] };
    } });
    assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv }), status);
    const statements = h.statements();
    const i = statements.indexOf(sqlCase);
    assert.equal(statements[i - 2], 'begin isolation level repeatable read');
    assert.match(statements[i + 1], /as "realVault"/);
    assert.equal(statements[i + 2], 'rollback');
    assert.equal(h.logs.some((line) => line.includes('"fixture_unsupported"')), value === false);
    assert.equal(h.coverage[0].failedCases, status);
  }
});

test('incorrect denial evidence fails checks and failure totals include unsupported coverage', async () => {
  // Assert the SQL requires the same evidence already exercised in the offline Batch 3 probe tests.
  const guardCase = discoverFixtureCases(readFixtureSource('25_signal_immutability.sql'))[0];
  const expectedMessage = /assert sqlerrm = '([^\n]+)'/.exec(guardCase)[1].replaceAll("''", "'");
  const frame = new RegExp(/split_part\(failure_context, chr\(10\), 1\) ~ '([^']+)'/.exec(guardCase)[1]);
  assert.equal(expectedMessage, batch3LevelsMessage);
  assert.match('PL/pgSQL function guard_signal_levels() line 5 at RAISE', frame);
  assert.doesNotMatch('PL/pgSQL function unrelated_guard() line 5 at RAISE', frame);
  assert.match(guardCase, /assert sqlerrm = [^\n]+\n\s+and split_part/);
  for (const file of ['19_terms.sql', '24_profile_display_name.sql', '25_signal_immutability.sql', '28_journal.sql',
    '32_closed_signal_and_first_candle.sql', '39_rls_isolation.sql']) {
    assert.doesNotMatch(readFixtureSource(file), /exception when insufficient_privilege[^\n]*then null/i);
  }

  const h = harness({ onQuery(sql) {
    if (sql === guardCase) throw Object.assign(new DatabaseError('wrong denial evidence', 0, 'error'), { code: 'P0004' });
    if (sql.includes('as "realVault"')) return { rows: [{ realVault: false }] };
  } });
  assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv, DatabaseError }), 1);
  assert.ok(h.logs.includes('{"phase":"fixture_sql","file":"25_signal_immutability.sql","case":1,"sqlstate":"P0004"}'));
  assert.ok(h.logs.includes('{"phase":"fixture_unsupported","file":"16_security.sql","case":3,"dependency":"supabase_vault"}'),
    h.logs.filter((line) => line.startsWith('{')).join('\n'));
  assert.doesNotMatch(h.logs.join(' '), /wrong denial evidence|sensitive details/);
  assert.deepEqual(h.coverage[0], { phase: 'fixture_coverage', discoveredFiles: fixtureFiles.size,
    discoveredCases: fixtureTotal, executedCases: fixtureTotal, passedCases: fixtureTotal - 2,
    failedCases: 2, unexecutedCases: 0 });
});

test('audited input handlers require the intended messages, constraint and routine frames', () => {
  const change = discoverFixtureCases(readFixtureSource('25_signal_immutability.sql'))[2];
  const result = discoverFixtureCases(readFixtureSource('32_closed_signal_and_first_candle.sql'))[0];
  assert.match(change, /exception when raise_exception then[\s\S]+Only levels can be changed here, not status[\s\S]+audited_signal_change[\s\S]+is not true then\s+raise;/);
  assert.match(change, /exception when check_violation then[\s\S]+failed_constraint = 'signal_audit_reason_check'[\s\S]+failed_table = 'signal_audit'[\s\S]+at SQL statement[\s\S]+is not true then\s+raise;/);
  assert.match(result, /exception when raise_exception then[\s\S]+Only the result can be changed here, not entry_price[\s\S]+audited_signal_result_change[\s\S]+is not true then\s+raise;/);
  for (const sql of [change, result]) {
    assert.doesNotMatch(sql, /exception when (raise_exception|check_violation) then null/);
  }
});

test('a child success requires bounded, complete fixture totals', async () => {
  const summary = { phase: 'fixture_coverage', discoveredFiles: fixtureFiles.size,
    discoveredCases: fixtureTotal, executedCases: fixtureTotal, passedCases: fixtureTotal,
    failedCases: 0, unexecutedCases: 0 };
  for (const output of ['', JSON.stringify({ ...summary, passedCases: fixtureTotal - 1 }) + '\n',
    JSON.stringify({ ...summary, message: 'unexpected text' }) + '\n',
    JSON.stringify({ ...summary, executedCases: fixtureTotal - 1, passedCases: fixtureTotal - 1, unexecutedCases: 1 }) + '\n']) {
    const { child, logs, options } = fixtureChild();
    const result = runFixtureChild(options);
    child.stderr.end(output);
    child.emit('close', 0);
    assert.equal(await result, false);
    assert.deepEqual(logs, ['Fixture child diagnostics rejected.']);
  }
});

test('replay accepts a terminal summary for 166 failures and rejects contradictory or incomplete streams', async () => {
  const records = [];
  for (const [file, count] of fixtureFiles) {
    for (let ordinal = 1; ordinal <= count; ordinal++) {
      records.push(JSON.stringify({ phase: 'fixture_sql', file, case: ordinal, sqlstate: '42501' }));
    }
  }
  const run = async (lines, expectedLogs) => {
    const { child, logs, options } = fixtureChild();
    const result = runFixtureChild(options);
    child.stderr.end(lines.join('\n') + '\n');
    child.emit('close', 1);
    await assert.rejects(result, { message: 'Fixture child exited unsuccessfully.' });
    assert.deepEqual(logs, expectedLogs);
  };
  const fullFailure = [...records, summary({ passedCases: 0, failedCases: fixtureTotal })];
  assert.ok(Buffer.byteLength(fullFailure.join('\n') + '\n') <= MAX_DIAGNOSTIC_BYTES);
  await run(fullFailure, fullFailure);
  const bad = ['Fixture child diagnostics rejected.'];
  await run(records, bad);
  await run([summary()], bad);
  await run([fixtureRecord, summary()], bad);
  await run([fixtureRecord, summary({ passedCases: fixtureTotal - 2, failedCases: 2 })], bad);
  await run([summary({ passedCases: fixtureTotal - 1, failedCases: 1 }), fixtureRecord], bad);
  const shutdown = ['{"phase":"session_shutdown","sqlstate":"08006"}', summary()];
  await run(shutdown, shutdown);
  const startup = ['{"phase":"connection","sqlstate":"08006"}',
    summary({ discoveredFiles: 0, discoveredCases: 0, executedCases: 0, passedCases: 0 })];
  await run(startup, startup);
});

test('diagnostics enforce phase fields and uniqueness across the whole stream', () => {
  const file = '01_candles.sql';
  const parse = (...records) => parseFixtureDiagnostics(records.map((record) => JSON.stringify(record)).join('\n') + '\n');
  for (const phase of ['configuration', 'fixture_discovery', 'operator_interruption', 'fixture_read']) {
    const record = phase === 'fixture_read' ? { phase, file } : { phase };
    assert.deepEqual(parse(record), [record]);
    assert.equal(parse({ ...record, sqlstate: '42501' }), null);
    assert.equal(parse({ ...record, case: 1 }), null);
    if (phase !== 'fixture_read') assert.equal(parse({ ...record, file }), null);
  }
  assert.equal(parse({ phase: 'fixture_read' }), null);
  assert.equal(parse({ phase: 'fixture_read', file: 'unknown.sql' }), null);
  for (const phase of ['case_begin', 'search_path', 'fixture_sql', 'rollback']) {
    assert.equal(parse({ phase, file }), null);
    assert.equal(parse({ phase, case: 1 }), null);
    const record = { phase, file, case: 1, sqlstate: '42501' };
    assert.deepEqual(parse(record), [record]);
    assert.equal(parse(record, { phase: 'session_shutdown' }, record), null);
  }
  assert.equal(parse({ phase: 'connection' }, { phase: 'connection', sqlstate: '08006' }), null);
  assert.equal(parse({ phase: 'connection', case: 1 }), null);
  assert.deepEqual(parse({ phase: 'fixture_sql', file, case: 1 }, { phase: 'rollback', file, case: 1 }), [
    { phase: 'fixture_sql', file, case: 1 }, { phase: 'rollback', file, case: 1 },
  ]);
});

test('child interruption exits replay with 130 after scratch cleanup even with keep', async () => {
  const h = harness();
  const { child, options } = fixtureChild();
  const result = runReplay({ ...h.opts, env: credentials, argv: ['--keep'], runFixtures(args) {
    const fixture = runFixtureChild({ ...options, ...args });
    child.stderr.end('{"phase":"operator_interruption"}\n' + summary({ discoveredFiles: 0,
      discoveredCases: 0, executedCases: 0, passedCases: 0 }) + '\n');
    child.emit('close', 130);
    return fixture;
  } });
  assert.equal(await result, 130);
  assert.equal(h.databases.size, 0);
  assert.equal(h.logs.at(-1), 'Replay interrupted.');
  assert.equal(h.logs.filter((line) => /interrupted|interruption/i.test(line)).length, 1);
});

test('an unexplained exit 130 cannot masquerade as a handled child interruption', async () => {
  const { child, logs, options } = fixtureChild();
  const result = runFixtureChild(options);
  child.stderr.end('{"phase":"operator_interruption"}\n');
  child.emit('close', 130);
  await assert.rejects(result, { message: 'Fixture child interruption diagnostics were incomplete or inconsistent.' });
  assert.deepEqual(logs, ['Fixture child diagnostics rejected.']);
});

test('parent interruption requests fixture child termination and suppresses raw child output', async () => {
  const { child, logs, options } = fixtureChild();
  const controller = new AbortController();
  const kills = [];
  child.kill = (signal) => kills.push(signal);
  const result = runFixtureChild({ ...options, signal: controller.signal });
  child.stderr.write(credentials.DOON_TEST_DB_PASSWORD);
  controller.abort();
  child.stderr.end();
  child.emit('close', null, 'SIGTERM');
  await assert.rejects(result, { message: 'Fixture child interrupted.' });
  assert.deepEqual(kills, ['SIGTERM']);
  assert.deepEqual(logs, []);
});

test('fixture subprocess startup, exit and signal failures use fixed labels', async () => {
  const secret = new Error(credentials.DOON_TEST_DB_PASSWORD);
  const { options } = fixtureChild();
  await assert.rejects(runFixtureChild({ ...options, spawnChild: () => { throw secret; } }),
    { message: 'Fixture child startup failed.' });

  for (const [code, exitSignal, error, message] of [
    [null, null, secret, 'Fixture child startup failed.'],
    [17, null, null, 'Fixture child exited unsuccessfully.'],
    [null, 'SIGTERM', null, 'Fixture child terminated by a signal.'],
  ]) {
    const h = fixtureChild();
    const result = runFixtureChild(h.options);
    if (error) h.child.emit('error', error);
    h.child.emit('close', code, exitSignal);
    await assert.rejects(result, { message });
    assert.deepEqual(h.logs, []);
  }
});

test('both runners and the replay refuse any server that is not local', async () => {
  const resolve = (host) => resolveValidationDb(runnerEnv, { readFile: readApproval({ host }) });
  for (const host of ['database.validation.example', 'db.internal', 'localhost.example']) {
    assert.throws(() => resolve(host), /local server/);
  }
  const remote = async () => [{ address: '203.0.113.7', family: 4 }];
  const loopback = async () => [{ address: '127.0.0.1', family: 4 }, { address: '::1', family: 6 }];
  await assert.rejects(assertLocalServer('localhost', remote), /local server/);
  await assert.doesNotReject(assertLocalServer('localhost', loopback));
  for (const runner of ['strict', 'admin']) {
    const h = harness();
    assert.equal(await runValidationTests({ ...h.opts, env: runnerEnv, runner, lookup: remote }), 1);
    assert.equal(h.events.length, 0, runner);
  }
  const h = harness();
  assert.equal(await runReplay({ ...h.opts, env: credentials, lookup: remote }), 1);
  assert.equal(h.events.length, 0);
});

test('the admin list is the reviewed set of internal tests and never holds a user isolation test', () => {
  assert.deepEqual([...adminFixtureFiles.keys()], ['41_app_status.sql', '44_log_retention.sql',
    '45_breaker_per_market.sql', '46_market_close_alerts.sql', '49_close_at_market_close.sql',
    '50_breaker_self_healing.sql', '51_retention_config.sql']);
  assert.equal(fixtureFiles.size + adminFixtureFiles.size, allFixtureFiles.size);
  for (const file of ['11_security_rls_and_rpcs.sql', '12_defense_in_depth.sql', '16_security.sql',
    '39_rls_isolation.sql', '42_account_deletion.sql', '43_export_my_data.sql']) {
    assert.ok(fixtureFiles.has(file) && !adminFixtureFiles.has(file), file);
  }
  for (const file of adminFixtureFiles.keys()) {
    assert.ok(discoverFixtureCases(readFixtureSource(file)).every((sql) => !actsAsAppUser(sql)), file);
  }
  assert.ok(discoverFixtureCases(readFixtureSource('39_rls_isolation.sql')).some(actsAsAppUser));
  assert.ok(discoverFixtureCases(readFixtureSource('43_export_my_data.sql')).every(actsAsAppUser));
});

test('the admin runner connects as the owner login, runs only its list and refuses a fixture that acts as a user', async () => {
  const h = harness();
  const adminEnv = { DOON_TEST_DB_APPROVAL_FILE: credentials.DOON_TEST_DB_APPROVAL_FILE,
    DOON_TEST_DB_MIGRATION_PASSWORD: credentials.DOON_TEST_DB_MIGRATION_PASSWORD, DOON_TEST_DB_NAME: 'doon_test' };
  assert.equal(await runValidationTests({ ...h.opts, env: adminEnv, runner: 'admin' }), 0);
  const adminCases = [...adminFixtureFiles.values()].reduce((sum, count) => sum + count, 0);
  assert.deepEqual(h.coverage, [{ phase: 'fixture_coverage', discoveredFiles: adminFixtureFiles.size,
    discoveredCases: adminCases, executedCases: adminCases, passedCases: adminCases, failedCases: 0, unexecutedCases: 0 }]);
  assert.ok(h.events.filter(([event]) => event === 'client').every(([, , user]) => user === approval.migrationRole));
  assert.ok(!h.statements().some((sql) => sql.includes('set local role authenticated')));
  assert.ok(!h.statements().includes(discoverFixtureCases(readFixtureSource('39_rls_isolation.sql'))[0]));

  const smuggled = harness();
  const file = '41_app_status.sql';
  const source = readFixtureSource(file).replace(/begin\r?\n/, 'begin\n  set local role authenticated;\n');
  assert.notEqual(source, readFixtureSource(file));
  assert.equal(await runValidationTests({ ...smuggled.opts, env: adminEnv, runner: 'admin',
    readFile: (name) => name.endsWith(file) ? source : smuggled.opts.readFile(name) }), 1);
  assert.ok(!smuggled.statements().includes('begin'));
});

test('the replay runs both runners, each child with only its own password', async () => {
  const runs = [];
  const h = harness();
  assert.equal(await runReplay({ ...h.opts, env: credentials, runFixtures: async ({ runner }) => {
    runs.push(runner);
    return true;
  } }), 0);
  assert.deepEqual(runs, ['strict', 'admin']);
  const failing = harness();
  const seen = [];
  assert.equal(await runReplay({ ...failing.opts, env: credentials, runFixtures: async ({ runner }) => {
    seen.push(runner);
    return runner === 'admin';
  } }), 1);
  assert.deepEqual(seen, ['strict', 'admin']);

  for (const runner of ['strict', 'admin']) {
    const child = new EventEmitter();
    child.stderr = new PassThrough();
    const files = runner === 'admin' ? adminFixtureFiles : fixtureFiles;
    const total = [...files.values()].reduce((sum, count) => sum + count, 0);
    const promise = runFixtureChild({ env: credentials, database: 'doon_test', oid: '123', runner, spawnChild: (_p, args, options) => {
      assert.deepEqual(args.slice(-3), runner === 'admin' ? ['123', '--replay', '--admin'] : [args.at(-3), '123', '--replay']);
      assert.deepEqual(Object.keys(options.env).sort(), ['DOON_TEST_DB_APPROVAL_FILE', 'DOON_TEST_DB_NAME',
        runner === 'admin' ? 'DOON_TEST_DB_MIGRATION_PASSWORD' : 'DOON_TEST_DB_PASSWORD'].sort());
      return child;
    } });
    child.stderr.end(JSON.stringify({ phase: 'fixture_coverage', discoveredFiles: files.size, discoveredCases: total,
      executedCases: total, passedCases: total, failedCases: 0, unexecutedCases: 0 }) + '\n');
    child.emit('close', 0);
    assert.equal(await promise, true, runner);
  }
});
