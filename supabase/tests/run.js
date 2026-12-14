// Run SQL fixtures on an approved validation database. Each case rolls back.
const fs = require('node:fs');
const path = require('node:path');
const { allFixtureFiles, runnerFiles, actsAsAppUser, verifyFixtureSource, fixtureCoverage, allowsSqlstate, isSqlstate,
  vaultCase } = require('../dev/fixture-diagnostics');
const {
  assertLocalServer, resolveValidationDb, verifyValidationDb,
  verifyFixturePrivileges, verifyMigrationOwnership,
  validationSession, validationCli,
} = require('../dev/validation-db');

const trustedPath = 'set local search_path to pg_catalog, public, extensions, pg_temp';
const vaultCapability = [
  'select exists (select 1 from pg_catalog.pg_extension e',
  "join pg_catalog.pg_depend d on d.refclassid = 'pg_catalog.pg_extension'::regclass and d.refobjid = e.oid",
  'join pg_catalog.pg_class c on c.oid = d.objid join pg_catalog.pg_namespace n on n.oid = c.relnamespace',
  "where e.extname = 'supabase_vault' and d.deptype = 'e' and d.classid = 'pg_catalog.pg_class'::regclass",
  "and d.objsubid = 0 and n.nspname = 'vault' and c.relname = 'decrypted_secrets' and c.relkind = 'v') as \"realVault\"",
].join('\n');

function reportFailure(errorLog, context, error, DatabaseError) {
  // Node and filesystem errors also carry codes. Only use PostgreSQL ErrorResponse codes.
  const sqlstate = DatabaseError && error instanceof DatabaseError ? error.code : undefined;
  errorLog(JSON.stringify(allowsSqlstate(context.phase) && isSqlstate(sqlstate) ? { ...context, sqlstate } : context));
}

// Two runners, both on the approved local server only:
//   strict (default): the restricted fixture role; every reviewed fixture except the admin list.
//   admin: the migration login that owns the scratch objects; only the files in admin-fixtures.json.
async function runValidationTests({ env, Client, signal, readFile, log = console.log,
  errorLog = console.error, coverageLog = log, listFiles = fs.readdirSync, expectedOid, DatabaseError,
  runner = 'strict', lookup } = {}) {
  let session;
  let closeError;
  let status = 1;
  let context = { phase: 'configuration' };
  const setContext = (phase, file, caseNumber, dependency) => {
    context = { phase, file, case: caseNumber, dependency };
  };
  const report = (error) => reportFailure(errorLog, context, error, DatabaseError);
  const totals = { discoveredFiles: 0, discoveredCases: 0, executedCases: 0, passedCases: 0,
    failedCases: 0, unexecutedCases: 0 };
  try {
    const files = runnerFiles(runner);
    const admin = runner === 'admin';
    const config = resolveValidationDb(env, { readFile, owner: admin });
    const connection = admin ? config.owner : config.fixture;
    await assertLocalServer(connection.host, lookup);
    signal?.throwIfAborted();
    setContext('connection');
    session = validationSession(Client, connection, signal, (error) => { closeError = error; });
    const { client } = session;
    await client.connect();
    setContext('identity_verification');
    await verifyValidationDb(client, connection, config, expectedOid);
    setContext('ownership_verification');
    await verifyMigrationOwnership(client, config);
    setContext('privilege_verification');
    await verifyFixturePrivileges(client, config);
    signal?.throwIfAborted();
    if (!admin) {
      setContext('role_switching');
      // Actual SET ROLE eligibility also covers membership SET options on PostgreSQL 16+.
      await client.query('begin; set local role authenticated; rollback');
    }
    setContext('assertion_setup');
    await client.query('set standard_conforming_strings = on; set plpgsql.check_asserts = on');
    await runTests(client, signal, log, listFiles, readFile ?? fs.readFileSync, setContext, report, totals, files, admin);
    status = totals.passedCases === totals.discoveredCases ? 0 : 1;
  } catch (error) {
    if (!signal?.aborted) report(error);
  } finally {
    if (session) {
      setContext('session_shutdown');
      try {
        if (!await session.close()) {
          report(closeError);
          status = 1;
        }
      } catch (error) {
        report(error);
        status = 1;
      }
    }
  }
  totals.unexecutedCases = totals.discoveredCases - totals.executedCases;
  if (signal?.aborted) {
    errorLog('{"phase":"operator_interruption"}');
    status = 130;
  }
  coverageLog(JSON.stringify(fixtureCoverage(totals)));
  return status;
}

async function runTests(client, signal, log, listFiles, readFile, setContext, report, totals, runnerSet, admin) {
  setContext('fixture_discovery');
  // Every reviewed file must be present, even the ones the other runner executes.
  const found = listFiles(__dirname).filter((file) => /\.sql$/i.test(file)).sort();
  let incomplete = found.length !== allFixtureFiles.size || new Set(found).size !== found.length
    || found.some((file) => !allFixtureFiles.has(file));
  const files = found.filter((file) => runnerSet.has(file));
  totals.discoveredFiles = files.length;
  incomplete ||= files.length !== runnerSet.size;
  const suite = new Map();
  const bodies = new Set();
  for (const file of new Set(files)) {
    signal?.throwIfAborted();
    try {
      setContext('fixture_read', file);
      const cases = verifyFixtureSource(file, readFile(path.join(__dirname, file), 'utf8'), bodies);
      // Tests that act as an app user check isolation and must stay under the restricted role.
      if (admin && cases.some(({ sql }) => actsAsAppUser(sql))) throw new Error('User isolation fixture in admin list');
      suite.set(file, cases);
      totals.discoveredCases += cases.length;
    } catch (error) {
      incomplete = true;
      report(error);
    }
  }
  if (incomplete) {
    setContext('fixture_discovery');
    throw new Error('Incomplete fixture discovery');
  }
  for (const [file, cases] of suite) {
    for (const [index, { sql, title }] of cases.entries()) {
      signal?.throwIfAborted();
      const caseNumber = index + 1;
      const label = file + ' case ' + caseNumber;
      const checksVault = file === vaultCase.file && title === vaultCase.title;
      let executed = false;
      let passed = false;
      setContext('case_begin', file, caseNumber);
      await client.query(checksVault ? 'begin isolation level repeatable read' : 'begin');
      try {
        setContext('search_path', file, caseNumber);
        await client.query(trustedPath);
        setContext('fixture_sql', file, caseNumber);
        executed = true;
        const result = await client.query(sql);
        const statements = Array.isArray(result) ? result : [result];
        if (!statements.length || statements.some((statement) => !statement?.command)) {
          throw new Error('Fixture returned no command completion');
        }
        signal?.throwIfAborted();
        if (checksVault) {
          const { rows } = await client.query(vaultCapability);
          if (rows.length !== 1 || typeof rows[0].realVault !== 'boolean') {
            throw new Error('Invalid Vault capability result');
          }
          if (!rows[0].realVault) {
            setContext('fixture_unsupported', file, caseNumber, vaultCase.dependency);
            report();
            continue;
          }
        }
        passed = true;
      } catch (error) {
        if (!executed) throw error;
        if (!signal?.aborted) report(error);
      } finally {
        // An interrupted connection rolls back server-side on disconnect.
        let rolledBack = false;
        try {
          if (!signal?.aborted) {
            setContext('rollback', file, caseNumber);
            await client.query('rollback');
            rolledBack = true;
            if (!executed) setContext('search_path', file, caseNumber);
          }
        } finally {
          if (executed) {
            totals.executedCases += 1;
            if (passed && rolledBack) {
              totals.passedCases += 1;
              log('  ok    ' + label);
            } else {
              totals.failedCases += 1;
            }
          }
        }
      }
    }
  }
}

if (require.main === module) {
  validationCli((signal) => {
    const { Client, DatabaseError } = require('pg');
    const args = process.argv.slice(2);
    const runner = args.includes('--admin') ? 'admin' : 'strict';
    const replay = args.includes('--replay');
    const expectedOid = args.find((value) => /^[1-9][0-9]*$/.test(value));
    return runValidationTests({ env: process.env, Client, DatabaseError, signal, expectedOid, runner,
      coverageLog: replay ? console.error : console.log });
  }).catch(() => {
    console.error(JSON.stringify({ phase: 'configuration' }));
    if (process.argv.includes('--replay')) {
      console.error(JSON.stringify(fixtureCoverage({ discoveredFiles: 0, discoveredCases: 0, executedCases: 0,
        passedCases: 0, failedCases: 0, unexecutedCases: 0 })));
    }
    process.exitCode = 1;
  });
}

module.exports = { runValidationTests };
