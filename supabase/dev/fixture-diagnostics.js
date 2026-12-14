const { scanFixture, fixtureFingerprint } = require('./fixture-integrity');
const manifest = require('../tests/fixture-manifest.json');
const adminList = require('../tests/admin-fixtures.json');

// Shared allowlists for the fixture runner and the replay subprocess boundary.
const sessionPhases = new Set([
  'configuration', 'connection', 'identity_verification', 'ownership_verification',
  'privilege_verification', 'role_switching', 'assertion_setup', 'fixture_discovery',
  'session_shutdown',
  'operator_interruption',
]);
const casePhases = new Set(['case_begin', 'search_path', 'fixture_sql', 'fixture_unsupported', 'rollback']);
const sqlstatePhases = new Set([
  'connection', 'identity_verification', 'ownership_verification', 'privilege_verification',
  'role_switching', 'assertion_setup', 'session_shutdown', 'case_begin', 'search_path', 'fixture_sql', 'rollback',
]);
// Every reviewed fixture, then the split between the two runners. The admin runner (owner login) runs only the
// files named in admin-fixtures.json; the strict runner (restricted fixture role) runs everything else.
const allFixtureFiles = new Map(Object.entries(manifest).map(([file, [count]]) => [file, count]));
const adminFixtureFiles = new Map(Object.keys(adminList).map((file) => {
  if (!allFixtureFiles.has(file)) throw new Error('Admin fixture list names an unreviewed file');
  return [file, allFixtureFiles.get(file)];
}));
const fixtureFiles = new Map([...allFixtureFiles].filter(([file]) => !adminFixtureFiles.has(file)));
const RUNNERS = Object.freeze({ strict: fixtureFiles, admin: adminFixtureFiles });
function runnerFiles(runner = 'strict') {
  const files = RUNNERS[runner];
  if (!files) throw new Error('Unknown fixture runner');
  return files;
}
// A test that acts as an app user is about user isolation and must run under the strict role.
const USER_IDENTITY = /\b(?:set\s+(?:local\s+)?role|reset\s+role|set_config\s*\(\s*'request\.jwt)/i;
function actsAsAppUser(sql) {
  return USER_IDENTITY.test(sql);
}
const vaultCase = Object.freeze({
  file: '16_security.sql',
  number: 3,
  title: 'secrets live in the Vault, only the database can read them, and no plain-text copy remains',
  dependency: 'supabase_vault',
});
const MAX_DIAGNOSTIC_BYTES = 16 * 1024;

function isSqlstate(value) {
  return typeof value === 'string' && value.length === 5 && /^[0-9A-Z]{5}$/.test(value)
    && !value.startsWith('00');
}

function discoverFixtureCases(source) {
  return scanFixture(source).map(({ sql }) => sql);
}

function verifyFixtureSource(file, source, bodies = new Set()) {
  const cases = scanFixture(source);
  const [count, fingerprint] = manifest[file];
  const hashes = new Set(cases.map(({ bodyHash }) => bodyHash));
  if (hashes.size !== cases.length || [...hashes].some((digest) => bodies.has(digest))) {
    throw new Error('Duplicate SQL fixture body');
  }
  if (cases.length !== count || fixtureFingerprint(cases) !== fingerprint) {
    throw new Error('SQL fixture differs from reviewed manifest');
  }
  if (file === vaultCase.file && cases[vaultCase.number - 1]?.title !== vaultCase.title) {
    throw new Error('Vault fixture identity differs from diagnostic protocol');
  }
  for (const digest of hashes) bodies.add(digest);
  return cases;
}

function fixtureCoverage(totals) {
  const { discoveredFiles, discoveredCases, executedCases, passedCases, failedCases, unexecutedCases } = totals;
  return { phase: 'fixture_coverage', discoveredFiles, discoveredCases, executedCases, passedCases, failedCases,
    unexecutedCases };
}

function allowsSqlstate(phase) {
  return sqlstatePhases.has(phase);
}

function parseFixtureDiagnostics(output, runner = 'strict') {
  const files = runnerFiles(runner);
  if (!output) return [];
  if (!output.endsWith('\n')) return null;
  const records = [];
  const seen = new Set();
  for (const line of output.slice(0, -1).split('\n')) {
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      return null;
    }
    if (!record || typeof record !== 'object') return null;
    const { phase, file, case: caseNumber, sqlstate } = record;
    const canonical = { phase };
    if (phase === 'fixture_coverage') {
      const coverage = fixtureCoverage(record);
      if (seen.has(JSON.stringify({ phase })) || JSON.stringify(coverage) !== line
        || !Object.values(coverage).slice(1).every((count) => Number.isSafeInteger(count) && count >= 0)
        || coverage.discoveredCases !== coverage.executedCases + coverage.unexecutedCases
        || coverage.executedCases !== coverage.passedCases + coverage.failedCases) return null;
      seen.add(JSON.stringify({ phase }));
      records.push(coverage);
      continue;
    }
    if (phase === 'fixture_read' || casePhases.has(phase)) {
      if (!files.has(file)) return null;
      canonical.file = file;
      if (casePhases.has(phase)) {
        if (!Number.isSafeInteger(caseNumber) || caseNumber < 1) return null;
        if (caseNumber > files.get(file)) return null;
        canonical.case = caseNumber;
        if (phase === 'fixture_unsupported') {
          if (file !== vaultCase.file || caseNumber !== vaultCase.number || record.dependency !== vaultCase.dependency) return null;
          canonical.dependency = vaultCase.dependency;
        }
      }
    } else if (!sessionPhases.has(phase)) {
      return null;
    }
    const key = JSON.stringify(canonical);
    if (seen.has(key)) return null;
    if (sqlstate !== undefined) {
      if (!allowsSqlstate(phase) || !isSqlstate(sqlstate)) return null;
      canonical.sqlstate = sqlstate;
    }
    if (JSON.stringify(canonical) !== line) return null;
    seen.add(key);
    records.push(canonical);
  }
  return records;
}

function validateFixtureCompletion(records, code, runner = 'strict') {
  const files = runnerFiles(runner);
  const coverage = records?.at(-1);
  if (coverage?.phase !== 'fixture_coverage' || ![0, 1, 130].includes(code)) return false;
  const events = records.slice(0, -1);
  const { discoveredFiles, discoveredCases, executedCases, failedCases } = coverage;
  const interrupted = code === 130;
  if (interrupted !== (events.at(-1)?.phase === 'operator_interruption')) return false;
  if (interrupted) events.pop();
  if (events.some(({ phase }) => phase === 'operator_interruption' || phase === 'fixture_coverage')) return false;
  const shutdown = events.at(-1)?.phase === 'session_shutdown';
  if (shutdown) events.pop();
  if (events.some(({ phase }) => phase === 'session_shutdown')) return false;
  if (code === 0 && (events.length || shutdown || failedCases)) return false;
  if (code === 1 && !events.length && !shutdown) return false;

  const discovery = events.at(-1)?.phase === 'fixture_discovery';
  const preflight = events.length === 1 && sessionPhases.has(events[0].phase) && !discovery;
  if (preflight) return !discoveredFiles && !discoveredCases;
  if (discovery || (!executedCases && interrupted && events.every(({ phase }) => phase === 'fixture_read'))) {
    return !executedCases && events.slice(0, discovery ? -1 : events.length)
      .every(({ phase }) => phase === 'fixture_read');
  }

  let offset = 0;
  const offsets = new Map();
  for (const [file, count] of files) {
    offsets.set(file, offset);
    offset += count;
  }
  if (discoveredFiles !== files.size || discoveredCases !== offset) return false;
  const failed = new Set();
  const stops = new Set(['case_begin', 'search_path', 'rollback']);
  let previous = 0;
  for (const [index, record] of events.entries()) {
    if (!casePhases.has(record.phase)) return false;
    const ordinal = offsets.get(record.file) + record.case;
    const stop = stops.has(record.phase);
    if (ordinal < previous || ordinal > executedCases + Number(stop) || (stop && index !== events.length - 1)) return false;
    if (stop && ordinal < executedCases + Number(record.phase !== 'rollback')) return false;
    if (ordinal <= executedCases) {
      if (failed.has(ordinal) && record.phase !== 'rollback') return false;
      failed.add(ordinal);
    }
    previous = ordinal;
  }
  return (interrupted || executedCases === discoveredCases || stops.has(events.at(-1)?.phase))
    && failedCases >= failed.size && failedCases <= failed.size + Number(interrupted);
}

module.exports = {
  fixtureFiles, allFixtureFiles, adminFixtureFiles, runnerFiles, actsAsAppUser, discoverFixtureCases, fixtureCoverage, allowsSqlstate, isSqlstate, MAX_DIAGNOSTIC_BYTES,
  parseFixtureDiagnostics, verifyFixtureSource, validateFixtureCompletion, vaultCase,
};
