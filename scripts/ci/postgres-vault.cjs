// Run genuine Vault separately from the PostgreSQL 16 stand-in and concurrency lab.
const fs = require('node:fs');
const { randomBytes, randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { demand, migrations, safeFailure } = require('../release/contract.cjs');
const { isSqlstate, verifyFixtureSource, vaultCase } = require('../../supabase/dev/fixture-diagnostics');

const image = 'ghcr.io/supabase/postgres@sha256:1fe65f6411963e7aee04b9bbf4dbec784879cf179e447ca54b040454bb01e6a7';
const database = 'doon_vault_ci';
const privateDir = '/tmp/doon-vault';
const vaultVersion = '0.3.2';
const createSecret = 'vault.create_secret(text,text,text,uuid)';
const updateSecret = 'vault.update_secret(uuid,text,text,text,uuid)';
const decrypt = 'vault._crypto_aead_det_decrypt(bytea,bytea,bigint,bytea,bytea)';
const getSecret = 'public.get_secret(text)';

const start = [
  'umask 077',
  'mkdir -m 700 -p ' + privateDir,
  'until test -f ' + privateDir + '/ready; do sleep 0.1; done',
  "printf '%s\\n' '#!/bin/sh' 'exec cat " + privateDir + "/root-key' >" + privateDir + '/getkey',
  'chmod 700 ' + privateDir + '/getkey',
  'initdb -D /var/lib/postgresql/data/doon --username=postgres --auth-local=peer --auth-host=scram-sha-256 --pwfile='
    + privateDir + '/bootstrap-password >/dev/null',
  'rm ' + privateDir + '/bootstrap-password',
  'exec postgres -D /var/lib/postgresql/data/doon -c listen_addresses= -c unix_socket_directories=' + privateDir
    + ' -c shared_preload_libraries=supabase_vault -c vault.getkey_script=' + privateDir
    + '/getkey -c log_statement=none -c log_min_error_statement=panic -c log_parameter_max_length=0'
    + ' -c log_parameter_max_length_on_error=0 -c log_error_verbosity=terse -c log_connections=off'
    + ' -c log_duration=off -c log_min_duration_statement=-1 -c log_min_duration_sample=-1 -c log_transaction_sample_rate=0',
].join('\n');

const provision = [
  'umask 077',
  'mkdir -m 700 -p ' + privateDir,
  'IFS= read -r key',
  'IFS= read -r password',
  '[[ $key =~ ^[0-9a-f]{64}$ && $password =~ ^[0-9a-f]{64}$ ]]',
  'printf "%s\\n" "$key" >' + privateDir + '/root-key',
  'printf "%s\\n" "$password" >' + privateDir + '/bootstrap-password',
  ': >' + privateDir + '/ready',
].join('\n');

function record(check, status, details = {}) {
  console.log(JSON.stringify({ check, status, ...details }));
}

function vaultStandins() {
  const source = fs.readFileSync('supabase/dev/replay.js', 'utf8').replace(/\r\n/g, '\n');
  const standins = source.match(/const STANDINS = \x60([\s\S]*?)\x60;/)?.[1];
  const mock = /^create schema vault;\n[\s\S]*?(?=^create publication supabase_realtime;$)/m;
  demand(standins && !standins.includes('$' + '{') && mock.test(standins), 'vault_standins_format_changed');
  const retained = standins.replace(mock, '');
  demand(!/\bvault\b/i.test(retained), 'unexpected_vault_standin');
  return retained;
}

function roleTest(role, body) {
  return 'begin; set local role ' + role + ';\n'
    + "do $$ begin assert current_user = '" + role + "', 'unexpected role';\n"
    + body + '\nend $$; rollback;';
}

function denied(statements) {
  return statements.map(statement => 'begin ' + statement
    + "; assert false, 'unexpected authorization'; exception when sqlstate '42501' then null; end;").join('\n');
}

function verifyInstall(sql) {
  sql('vault_extension', "create extension supabase_vault version '" + vaultVersion + "';");
  sql('vault_provenance', "do $$ begin assert current_setting('server_version_num')::int = 170012;"
    + " assert exists (select from pg_catalog.pg_extension e"
    + " join pg_catalog.pg_depend d on d.refclassid='pg_catalog.pg_extension'::regclass and d.refobjid=e.oid"
    + " join pg_catalog.pg_class c on d.classid='pg_catalog.pg_class'::regclass and d.objid=c.oid"
    + " join pg_catalog.pg_namespace n on n.oid=c.relnamespace"
    + " where e.extname='supabase_vault' and e.extversion='" + vaultVersion + "' and d.deptype='e'"
    + " and d.objsubid=0 and n.nspname='vault' and c.relname='decrypted_secrets' and c.relkind='v');"
    + " assert current_setting('log_statement')='none' and current_setting('log_min_error_statement')='panic'"
    + " and current_setting('log_parameter_max_length')='0' and current_setting('log_parameter_max_length_on_error')='0'"
    + " and current_setting('log_duration')='off' and current_setting('log_min_duration_statement')='-1'"
    + " and current_setting('log_min_duration_sample')='-1' and current_setting('log_transaction_sample_rate')='0'; end $$;");
}

function verifyRoles(sql, values) {
  // Reproduce the reviewed Supabase image's service_role Vault grants in this clean cluster.
  sql('vault_test_grants', 'grant usage on schema vault to service_role;'
    + ' grant select, delete on vault.secrets, vault.decrypted_secrets to service_role;'
    + ' grant execute on function ' + [createSecret, updateSecret, decrypt].join(', ') + ' to service_role;'
    + ' grant select on public.app_secrets to doon_vault_fixture;'
    + ' grant execute on function ' + getSecret + ' to doon_vault_fixture;');

  sql('vault_helper_acl', "do $$ begin assert exists (select from pg_proc p where p.oid='"
    + getSecret + "'::regprocedure and p.prosecdef and p.proowner='postgres'::regrole);"
    + ' assert not exists (select from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,'
    + " acldefault('f', p.proowner))) a where p.oid='" + getSecret + "'::regprocedure and a.grantee=0); end $$;");
  // Fail on an unreviewed decryption overload instead of leaving it outside the role matrix.
  const discovered = sql('vault_decrypt_inventory', "select p.proname || '(' || replace(oidvectortypes(p.proargtypes), ' ', '') || ')'"
    + " from pg_proc p where p.pronamespace='vault'::regnamespace and p.proname like '%decrypt%';");
  demand(discovered.trim() === decrypt.replace('vault.', ''), 'vault_decrypt_inventory_changed');

  const directWrites = [
    "insert into vault.secrets (name, secret) values ('denied', 'synthetic')",
    "update vault.secrets set secret='synthetic' where name='service_role_key'",
    'delete from vault.secrets where false',
    'update vault.decrypted_secrets set name=name where false',
    'delete from vault.decrypted_secrets where false',
    "insert into public.app_secrets (key, value) values ('denied','synthetic')",
    "update public.app_secrets set value='synthetic' where false",
    'delete from public.app_secrets where false',
  ];
  const appOperations = [
    'perform name, description from vault.secrets limit 1',
    'perform secret from vault.secrets limit 1',
    'perform name from vault.decrypted_secrets limit 1',
    'perform decrypted_secret from vault.decrypted_secrets limit 1',
    'perform value from public.app_secrets limit 1',
    "perform public.get_secret('service_role_key')",
    "perform vault.create_secret('synthetic', 'denied', '', null::uuid)",
    "perform vault.update_secret('00000000-0000-0000-0000-000000000001'::uuid, 'synthetic', null, null, null)",
    "perform vault._crypto_aead_det_decrypt(''::bytea, ''::bytea, 0::bigint, ''::bytea, ''::bytea)",
    ...directWrites,
  ];
  for (const role of ['doon_vault_public', 'anon', 'authenticated', 'doon_vault_inherited']) {
    const inherited = role === 'doon_vault_inherited'
      ? "assert pg_has_role(current_user, 'authenticated', 'USAGE');\n" : '';
    sql('vault_denial_' + role, roleTest(role, inherited + denied(appOperations)));
    record('vault_denial', 'passed', { role, operations: appOperations.length, sqlstate: '42501' });
  }

  const exact = Object.entries(values).map(([key, value]) =>
    "assert public.get_secret('" + key + "') = '" + value + "';").join('\n');
  sql('vault_fixture_role', roleTest('doon_vault_fixture', exact
    + "\nassert public.get_secret('no_such_secret') is null;\n"
    + denied(['perform decrypted_secret from vault.decrypted_secrets limit 1',
      'perform secret from vault.secrets limit 1', "perform vault.create_secret('synthetic','denied')",
      "perform vault.update_secret('00000000-0000-0000-0000-000000000001'::uuid,'synthetic')",
      "perform vault._crypto_aead_det_decrypt(''::bytea, ''::bytea, 0::bigint, ''::bytea, ''::bytea)"])));
  record('vault_restricted_lookup', 'passed', { role: 'doon_vault_fixture' });

  sql('vault_service_role', roleTest('service_role',
    "assert (select rolbypassrls from pg_roles where rolname=current_user);\n"
    + "assert (select decrypted_secret='" + values.service_role_key
    + "' from vault.decrypted_secrets where name='service_role_key');\n"
    + "perform vault.create_secret('" + values.service_role_key + "', 'synthetic-service-role');\n"
    + "perform vault.update_secret((select id from vault.secrets where name='synthetic-service-role'), '"
    + values.twelvedata_api_key + "');\n"
    + "assert (select decrypted_secret='" + values.twelvedata_api_key
    + "' from vault.decrypted_secrets where name='synthetic-service-role');\n"
    + denied(["perform public.get_secret('service_role_key')", ...directWrites.slice(0, 2)])));
  record('vault_privileged_role', 'passed', { role: 'service_role' });
}

function ciContainerLabels() {
  const run = process.env.GITHUB_RUN_ID ?? '';
  const attempt = process.env.GITHUB_RUN_ATTEMPT ?? '';
  if (!/^\d+$/.test(run) || !/^\d+$/.test(attempt)) return [];
  return ['--label', 'doon.ci.postgres-run=' + run + '-' + attempt];
}

function trackInterruption() {
  let interrupted = false;
  const mark = () => { interrupted = true; };
  process.on('SIGINT', mark);
  process.on('SIGTERM', mark);
  return {
    get interrupted() { return interrupted; },
    async checkpoint() {
      await new Promise(resolve => setImmediate(resolve));
      demand(!interrupted, 'postgres_ci_interrupted');
    },
    close() {
      process.off('SIGINT', mark);
      process.off('SIGTERM', mark);
    },
  };
}

async function verifyVault() {
  const interruption = trackInterruption();
  const name = 'doon109-vault-' + randomUUID();
  const rootKey = randomBytes(32).toString('hex');
  const password = randomBytes(32).toString('hex');
  const values = { service_role_key: randomBytes(32).toString('hex'), twelvedata_api_key: randomBytes(32).toString('hex') };
  const canaries = [rootKey, password, ...Object.values(values)];
  const nodeOptions = { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 90000 };
  function docker(args, input) {
    const result = spawnSync('docker', args, { ...nodeOptions, input });
    const output = (result.stdout || '') + (result.stderr || '');
    demand(!canaries.some(value => output.includes(value)), 'vault_secret_canary_detected');
    return result;
  }
  function command(code, args, input) {
    const result = docker(args, input);
    demand(!result.error && result.status === 0, code);
    return result;
  }
  const psql = (db, code, body) => {
    const result = docker(['exec', '-i', name, 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=sqlstate',
      '-h', privateDir, '-U', 'postgres', '-d', db], 'set plpgsql.check_asserts = on;\n' + body);
    if (result.error || result.status !== 0) {
      const sqlstate = result.stderr?.match(/^ERROR:\s+([0-9A-Z]{5})(?:\s|$)/m)?.[1];
      record(code, 'failed', isSqlstate(sqlstate) ? { sqlstate } : {});
      demand(false, 'vault_sql_failed');
    }
    return result.stdout;
  };
  const sql = psql.bind(null, database);
  let started = false;
  try {
    command('vault_container_start', ['run', '--detach', '--pull=never', '--name', name, '--network', 'none',
      '--user', 'postgres', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
      '--memory', '1g', '--cpus', '2', ...ciContainerLabels(), '--tmpfs', '/tmp:rw,exec,nosuid,nodev,mode=1777,size=32m',
      '--tmpfs', '/var/lib/postgresql/data:rw,noexec,nosuid,nodev,mode=1777,size=768m',
      '--entrypoint', '/bin/bash', image, '-ceu', start]);
    started = true;
    await interruption.checkpoint();
    command('vault_credential_transfer', ['exec', '-i', name, '/bin/bash', '-ceu', provision], rootKey + '\n' + password + '\n');
    let ready = false;
    for (let i = 0; i < 60; i++) {
      await interruption.checkpoint();
      if (docker(['exec', name, 'pg_isready', '-q', '-h', privateDir, '-U', 'postgres']).status === 0) {
        ready = true;
        break;
      }
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    demand(ready, 'vault_postgres_unavailable');
    command('vault_key_script_check', ['exec', '-i', name, '/bin/bash', '-ceu',
      'IFS= read -r expected; [[ $(/tmp/doon-vault/getkey) == "$expected" && ! -e /tmp/doon-vault/bootstrap-password ]]'], rootKey + '\n');
    psql('postgres', 'vault_database_bootstrap', 'create role anon nologin; create role authenticated nologin;'
      + ' create role service_role nologin bypassrls; create role doon_vault_public nologin;'
      + ' create role doon_vault_inherited nologin; grant authenticated to doon_vault_inherited;'
      + ' create role doon_vault_fixture nologin; create database ' + database + ' template template0;');
    verifyInstall(sql);
    sql('vault_smoke', "begin; do $$ begin perform vault.create_secret('" + values.service_role_key
      + "', 'synthetic-smoke'); assert (select decrypted_secret='" + values.service_role_key
      + "' from vault.decrypted_secrets where name='synthetic-smoke');"
      + " assert (select strpos(secret,'" + values.service_role_key
      + "')=0 from vault.secrets where name='synthetic-smoke'); end $$; rollback;");
    record('vault_smoke', 'passed', { postgres: '17.12', extension: vaultVersion });

    const list = migrations(process.cwd());
    const seedAt = '20261127001200_secrets_to_vault.sql';
    demand(list.some(m => m.file === seedAt) && list.some(m => m.file === '20261127001300_empty_app_secrets.sql'),
      'vault_migrations_missing');
    sql('vault_non_vault_standins', vaultStandins());
    for (const migration of list) {
      await interruption.checkpoint();
      if (migration.file === seedAt) {
        const rows = Object.entries(values).map(([key, value]) => "('" + key + "','" + value + "')");
        sql('vault_seed_legacy', 'insert into public.app_secrets(key,value) values ' + rows.join(',') + ';');
      }
      const body = fs.readFileSync('supabase/migrations/' + migration.file, 'utf8')
        .replace(/^create extension if not exists (pg_net|pg_cron)[^;]*;/gim, '-- isolated stand-in');
      sql(migration.file, 'begin;\n' + body + '\ncommit;');
    }
    sql('vault_migrated_storage', 'do $$ begin assert not exists (select from public.app_secrets);'
      + " assert (select count(*)=2 from vault.secrets where name in ('service_role_key','twelvedata_api_key'));"
      + Object.values(values).map(value => " assert not exists (select from vault.secrets where strpos(secret,'"
        + value + "')>0 or strpos(coalesce(name,''),'" + value + "')>0 or strpos(description,'"
        + value + "')>0);").join('') + ' end $$;');
    record('vault_migration_replay', 'passed', { migrations: list.length });
    await interruption.checkpoint();
    verifyRoles(sql, values);

    const cases = verifyFixtureSource(vaultCase.file, fs.readFileSync('supabase/tests/' + vaultCase.file, 'utf8'));
    const fixture = cases[vaultCase.number - 1];
    demand(fixture?.title === vaultCase.title, 'vault_fixture_missing');
    sql('vault_fixture', 'begin; set local role doon_vault_fixture;'
      + ' set local search_path=pg_catalog,public,extensions,pg_temp;\n' + fixture.sql + '\nrollback;');
    await interruption.checkpoint();
  } finally {
    try {
      if (started) {
        const stopped = docker(['stop', '--time', '5', name]);
        const logs = command('vault_log_capture_failed', ['logs', name]);
        demand(!stopped.error && stopped.status === 0, 'vault_shutdown_failed');
        demand(/vault primary server secret key loaded/.test(logs.stdout + logs.stderr), 'vault_key_preload_not_confirmed');
      }
    } finally {
      try {
        if (started) {
          command('vault_cleanup_failed', ['rm', '--force', '--volumes', name]);
        } else {
          const leftover = command('vault_cleanup_check_failed', ['ps', '--all', '--filter', 'name=^/' + name + '$', '--format', '{{.Names}}']);
          if (leftover.stdout.trim()) command('vault_cleanup_failed', ['rm', '--force', '--volumes', name]);
        }
      } finally {
        interruption.close();
      }
      demand(!interruption.interrupted, 'postgres_ci_interrupted');
    }
  }
  record('vault_canary_scan', 'passed');
  record('vault_cleanup', 'passed');
  record('sql', 'passed', { file: vaultCase.file, case: vaultCase.number, dependency: 'real-vault' });
}

module.exports = { ciContainerLabels, trackInterruption, verifyVault };

if (require.main === module) {
  verifyVault().catch(error => {
    record('vault', 'failed', { code: safeFailure(error) });
    process.exitCode = 1;
  });
}
