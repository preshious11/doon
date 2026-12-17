// Ephemeral, network-none, socket-only integration lab. No hosted credentials or mounts.
// This complements DOON-106's independently approved TLS runner; it does not replace that boundary.
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { migrations, demand, safeFailure } = require('../release/contract.cjs');
const { inventory } = require('./inventory.cjs');
const { verifyFixtureSource, allFixtureFiles, vaultCase } = require('../../supabase/dev/fixture-diagnostics');
const { ciContainerLabels, trackInterruption, verifyVault } = require('./postgres-vault.cjs');
const { verifyDatabaseTypes } = require('./database-types.cjs');
const image = 'postgres@sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a';
const name = 'doon109-ci-' + randomUUID();
function docker(args, input) {
  const r = spawnSync('docker', args, { input, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 180000, shell: false });
  demand(!r.error && r.status === 0, 'isolated_postgres_command_failed');
  return r.stdout;
}
const sql = (db, input) => docker(['exec', '-i', name, 'psql', '-Xq', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', db], input);
const record = (check, status, rest = {}) => console.log(JSON.stringify({ check, status, ...rest }));
async function main() {
  const interruption = trackInterruption();
  const typesOnly = process.argv[2] === '--write-types';
  let started = false; let failed = false;
  let passed = 0, errors = 0, deferred = 0;
  try {
    docker(['run', '--detach', '--name', name, '--network', 'none', '--memory', '1g', '--cpus', '2', ...ciContainerLabels(),
      '--tmpfs', '/var/lib/postgresql/data:rw,noexec,nosuid,size=768m', '--volume', '/var/run/postgresql',
      '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', image,
      '-c', 'listen_addresses=', '-c', 'max_connections=30']);
    started = true;
    let ready = false;
    for (let i = 0; i < 40; i++) {
      try {
        // The image also briefly starts a socket-only server during initdb.
        docker(['exec', name, 'sh', '-c', 'test "$(cat /proc/1/comm)" = postgres']);
        sql('postgres', 'select 1');
        ready = true;
        break;
      } catch { await new Promise(resolve => setTimeout(resolve, 250)); }
    }
    demand(ready, 'isolated_postgres_unavailable');
    sql('postgres', `create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
      create role doon_monitor nologin;
      create database doon_109_seed;`);
    const source = fs.readFileSync('supabase/dev/replay.js', 'utf8');
    const standins = source.match(/const STANDINS = `([\s\S]*?)`;/)?.[1];
    demand(standins && !standins.includes('${'), 'standins_format_changed');
    sql('doon_109_seed', standins);
    for (const m of migrations(process.cwd())) {
      await interruption.checkpoint();
      const body = fs.readFileSync('supabase/migrations/' + m.file, 'utf8').replace(/^create extension if not exists (pg_net|pg_cron)[^;]*;/gim, '-- isolated stand-in');
      sql('doon_109_seed', 'begin;\n' + body + '\ncommit;');
    }
    sql('doon_109_seed', `insert into latest_prices(asset_id,price,change_24h_pct,fetched_at,is_sample)
      select id,1,0,now(),false from assets on conflict(asset_id) do nothing;`);
    sql('doon_109_seed', 'create schema doon_fixture_helpers');
    record('migration-replay', 'passed');
    verifyDatabaseTypes(docker, name, typesOnly);
    record('database-types', 'passed');
    if (typesOnly) return;
    const inv = inventory(); record('fixture-inventory', inv.status, inv); failed ||= inv.status !== 'passed';
    for (const file of allFixtureFiles.keys()) {
      let cases;
      try { cases = verifyFixtureSource(file, fs.readFileSync('supabase/tests/' + file, 'utf8')); }
      catch { continue; } // Already a required failure in inventory, never counted as passed.
      for (const [i, item] of cases.entries()) {
        await interruption.checkpoint();
        if (file === vaultCase.file && i + 1 === vaultCase.number) { deferred++; continue; }
        try { sql('doon_109_seed', 'begin; set local search_path=pg_catalog,public,extensions,pg_temp;\n' + item.sql + '\nrollback;'); passed++; }
        catch { errors++; record('sql', 'failed', { file, case: i + 1 }); }
      }
    }
    record('stand-in-sql-summary', errors || inv.status !== 'passed' ? 'failed' : 'complete', { passed, failed: errors, deferred });
    failed ||= errors > 0 || deferred !== 1;
    const specs = { 'isolation/publication.spec': 'doon_104', 'isolation/push-delivery.spec': 'doon_102',
      'isolation/push-ownership.spec': 'doon_103', 'isolation/release.spec': 'doon_109',
      'isolation/pipeline-health.spec': 'doon_105', 'isolation/preferences.spec': 'doon_107',
      'isolation/terms.spec': 'doon_108', 'isolation/terms-push.spec': 'doon_108_push',
      'retention/cleanup.spec': 'doon110', 'isolation/market-data.spec': 'doon_111' };
    const actual = ['isolation', 'retention'].flatMap(dir => fs.readdirSync('supabase/tests/' + dir)
      .filter(f => f.endsWith('.spec')).map(f => dir + '/' + f));
    demand(actual.length === Object.keys(specs).length && actual.every(f => Object.hasOwn(specs, f)), 'concurrency_inventory_changed');
    let permutations = 0;
    for (const [file, prefix] of Object.entries(specs)) {
      const body = fs.readFileSync('supabase/tests/' + file, 'utf8');
      const cases = body.split(/\r?\n/).filter(l => l.startsWith('permutation '));
      demand(cases.length > 0, 'concurrency_permutations_missing');
      for (const permutation of cases) {
        await interruption.checkpoint();
        const db = prefix + '_case_' + (++permutations);
        sql('postgres', 'create database ' + db + ' template doon_109_seed');
        try {
          const output = docker(['exec', '-i', '-u', 'postgres', name, '/usr/lib/postgresql/16/lib/pgxs/src/test/isolation/isolationtester', 'dbname=' + db],
            body.split(/\r?\n/).filter(l => !l.startsWith('permutation ')).join('\n') + '\n' + permutation + '\n');
          demand(!/(^|\n)(ERROR|FATAL):|assertion failed|deadlock detected/i.test(output), 'concurrency_assertion_failed');
          record('concurrency', 'passed', { file, permutation: permutations });
        } catch { failed = true; record('concurrency', 'failed', { file, permutation: permutations }); }
        sql('postgres', 'drop database ' + db);
      }
    }
    sql('postgres', 'create database doon_103_ci_ownership template doon_109_seed');
    sql('doon_103_ci_ownership', fs.readFileSync('supabase/tests/isolation/push-ownership.sql', 'utf8'));
    record('push-ownership-sql', 'passed');
    sql('postgres', 'create database doon_egress_acl template doon_109_seed');
    sql('doon_egress_acl', fs.readFileSync('supabase/tests/isolation/egress-privileges.sql', 'utf8'));
    record('egress-authorization', 'passed');
    sql('postgres', 'create database doon_105_case_0 template doon_109_seed');
    sql('doon_105_case_0', fs.readFileSync('supabase/tests/isolation/pipeline-health.sql', 'utf8'));
    record('pipeline-health-sql', 'passed');
    sql('postgres', 'create database doon_107_preferences template doon_109_seed');
    sql('doon_107_preferences', fs.readFileSync('supabase/tests/isolation/preferences.sql', 'utf8'));
    record('preferences-sql', 'passed');
    for (const [i, file] of ['terms.sql', 'terms-preferences.sql', 'terms-push.sql'].entries()) {
      const db = 'doon_108_sql_' + i;
      sql('postgres', 'create database ' + db + ' template doon_109_seed');
      sql(db, fs.readFileSync('supabase/tests/isolation/' + file, 'utf8'));
      record('terms-sql', 'passed', { file });
    }
    for (const [i, file] of ['cleanup.sql', 'plans.sql'].entries()) {
      const db = 'doon110_sql_' + i;
      sql('postgres', 'create database ' + db + ' template doon_109_seed');
      sql(db, fs.readFileSync('supabase/tests/retention/' + file, 'utf8'));
      record('retention-sql', 'passed', { file });
    }
    record('real-supabase-integration', 'unsupported', { requiredBeforeDeployment: true });
  } catch (e) { failed = true; record('postgres', 'failed', { code: safeFailure(e) }); }
  finally {
    if (started) { try { docker(['rm', '--force', '--volumes', name]); } catch { failed = true; record('cleanup', 'failed'); } }
    if (typesOnly) {
      if (failed || interruption.interrupted) process.exitCode = 1;
      interruption.close();
    }
  }
  if (typesOnly) { interruption.close(); if (failed) process.exitCode = 1; return; }
  let vaultPassed = false;
  try {
    await interruption.checkpoint();
    await verifyVault();
    vaultPassed = true;
  } catch (e) {
    record('vault', 'failed', { code: safeFailure(e) });
  } finally {
    interruption.close();
  }
  failed ||= !vaultPassed || interruption.interrupted;
  record('sql-summary', failed ? 'failed' : 'passed', {
    passed: passed + Number(vaultPassed), failed: errors + Number(!vaultPassed), unsupported: 0,
  });
  if (failed) process.exitCode = 1;
}
if (require.main === module) void main();
