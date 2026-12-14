const { isDeepStrictEqual } = require('node:util');
const { DatabaseError } = require('pg');
const { runReplay, runFixtureChild } = require('./replay');
const {
  resolveValidationDb, validationCli, validationSession, verifyValidationDb,
  verifyFixturePrivileges, verifyMigrationOwnership,
} = require('./validation-db');
const { isSqlstate } = require('./fixture-diagnostics');

const trustedPath = 'set local search_path to pg_catalog, public, extensions, pg_temp';
const levels = ['guard_signal_levels', "A published signal's direction, timeframe, entry, stop and targets cannot be changed"];
const audited = [
  {
    id: 'audited_change_guard', routine: 'audited_signal_change', signature: 'uuid,jsonb,text,text',
    guard: levels, changes: { stop_loss: 96.5 },
  },
  {
    id: 'audited_delete_guard', routine: 'audited_signal_delete', signature: 'uuid,text,text',
    guard: ['guard_signal_delete', 'Signals and their events are never deleted'],
  },
  {
    id: 'audited_result_guard', routine: 'audited_signal_result_change', signature: 'uuid,jsonb,text,text',
    guard: ['guard_closed_signal', 'A closed signal cannot be reopened or have its result changed'],
    changes: { close_note: 'batch3 correction' }, terminal: true,
  },
];

function requireCheck(condition) {
  if (!condition) throw new Error('Batch 3 check failed');
}

async function report(id, emit, check) {
  try {
    const result = await check();
    emit({ id, status: 'pass', ...(result === '42501' && { sqlstate: result }) });
    return result;
  } catch (error) {
    const sqlstate = error instanceof DatabaseError ? error.code : undefined;
    emit({ id, status: 'fail', ...(isSqlstate(sqlstate) && { sqlstate }) });
    throw error;
  }
}

async function usingSession(Client, connection, signal, emit, work) {
  signal?.throwIfAborted();
  const session = validationSession(Client, connection, signal);
  try {
    await report('connection', emit, () => session.client.connect());
    return await work(session.client);
  } finally {
    await report('session_close', emit, async () => requireCheck(await session.close()));
  }
}

async function verifyTrustedPath(client, config) {
  const { rows } = await client.query(`
    select pg_catalog.pg_my_temp_schema() = 0
      and not exists (
        select 1
        from (values ($1::name), ('authenticated'::name), ('anon'::name)) as roles(role_name)
        cross join (values ('pg_catalog'), ('public'), ('extensions')) as schemas(schema_name)
        where pg_catalog.has_schema_privilege(roles.role_name, schemas.schema_name, 'CREATE')
      )
      and not pg_catalog.has_database_privilege($2::name, pg_catalog.current_database(), 'TEMP')
      as trusted
  `, [config.fixtureRole, config.migrationRole]);
  requireCheck(rows.length === 1 && rows[0].trusted === true);
}

async function setOverride(client, value) {
  const { rows } = await client.query(
    "select pg_catalog.set_config('doon.audited_override', $1, true) as setting", [value]);
  requireCheck(rows.length === 1 && rows[0].setting === value);
}

async function seedSignal(client, terminal) {
  const { rows } = await client.query(`
    insert into public.signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3,
      status, is_sample, published_at, expires_at, entry_reached_at, closed_at, result_r)
    select a.id, 'buy', '1h', 100, 97, 103, 106, 109,
      case when $1 then 'stopped'::public.signal_status else 'active'::public.signal_status end,
      false, now() - interval '3 hours', now() + interval '1 day',
      case when $1 then now() - interval '2 hours' end,
      case when $1 then now() - interval '1 hour' end, case when $1 then -1 end
    from public.assets a
    where a.asset_class = 'crypto' and not exists (
      select 1 from public.signals s where s.asset_id = a.id and s.direction = 'buy'
        and s.timeframe = '1h' and not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit')
    )
    order by a.id limit 1
    returning id
  `, [terminal]);
  requireCheck(rows.length === 1 && typeof rows[0].id === 'string');
  return rows[0].id;
}

async function signalState(client, id) {
  const { rows } = await client.query(`
    select (select pg_catalog.to_jsonb(s) from public.signals s where s.id = $1) as signal,
      (select count(*)::int from public.signal_audit where signal_id = $1) as audits
  `, [id]);
  requireCheck(rows.length === 1 && rows[0].audits === 0);
  return rows[0].signal;
}

function guardRejected(error, [guard, message], definer) {
  if (!(error instanceof DatabaseError) || error.code !== '42501'
      || error.message !== message || typeof error.where !== 'string') return false;
  const frames = error.where.split('\n');
  const raised = new RegExp(`^PL/pgSQL function (?:public\\.)?${guard}\\(\\) line \\d+ at RAISE$`);
  if (!raised.test(frames[0])) return false;
  if (!definer) return true;
  const called = new RegExp(`^PL/pgSQL function (?:public\\.)?${definer.routine}\\(${definer.signature}\\) line \\d+ at SQL statement$`);
  return frames.slice(1).some((frame) => called.test(frame));
}

async function expectDenial(client, action, matches, verifyRollback) {
  await client.query('savepoint batch3_denial');
  let completed = false;
  let denial;
  try {
    await action();
    completed = true;
  } catch (error) {
    denial = error;
  } finally {
    requireCheck((await client.query('rollback to savepoint batch3_denial')).command === 'ROLLBACK');
    await client.query('release savepoint batch3_denial');
  }
  requireCheck(!completed);
  if (!matches(denial)) throw denial;
  await verifyRollback?.();
  return '42501';
}

async function checkAppAcl(client, role) {
  const { rows } = await client.query(`
    select not exists (
      select 1 from unnest($2::text[]) as routines(signature)
      where pg_catalog.has_function_privilege($1::name, signature::regprocedure, 'EXECUTE')
    )
    and not pg_catalog.has_table_privilege($1::name, 'public.signal_audit', 'SELECT')
    and not pg_catalog.has_any_column_privilege($1::name, 'public.signal_audit', 'SELECT')
    and not pg_catalog.has_table_privilege($1::name, 'public.signals', 'UPDATE,DELETE')
    and not pg_catalog.has_any_column_privilege($1::name, 'public.signals', 'UPDATE') as restricted
  `, [role, ['public.signal_override_open()', ...audited.map((probe) => `public.${probe.routine}(${probe.signature})`)]]);
  requireCheck(rows.length === 1 && rows[0].restricted === true);
}

async function verifyDefiner(client, config, probe) {
  const { rows } = await client.query(`
    select p.prosecdef and p.proowner = $2::regrole
      and p.proconfig = array['search_path=public']
      and pg_catalog.has_function_privilege(current_user, p.oid, 'EXECUTE')
      and pg_catalog.has_function_privilege(p.proowner, 'public.signal_override_open()', 'EXECUTE') as expected
    from pg_catalog.pg_proc p where p.oid = $1::regprocedure
  `, [`public.${probe.routine}(${probe.signature})`, config.migrationRole]);
  requireCheck(rows.length === 1 && rows[0].expected === true);
}

async function runControls({ Client, config, oid, signal, emit }) {
  const transaction = (work) => usingSession(Client, config.fixture, signal, emit, async (client) => {
    await report('fixture_identity_and_acl', emit, async () => {
      await verifyValidationDb(client, config.fixture, config, oid);
      await verifyMigrationOwnership(client, config);
      await verifyFixturePrivileges(client, config);
    });
    let id;
    await client.query('begin');
    try {
      await client.query(trustedPath);
      await report('trusted_search_path', emit, () => verifyTrustedPath(client, config));
      await work(client, async (terminal = false) => {
        id = await seedSignal(client, terminal);
        return id;
      });
    } finally {
      // An aborted session is closed by validationSession and PostgreSQL rolls it back.
      if (!signal?.aborted) {
        await report('transaction_rollback', emit, async () => {
          requireCheck((await client.query('rollback')).command === 'ROLLBACK');
          if (id) requireCheck(await signalState(client, id) === null);
        });
      }
    }
  });

  await transaction(async (client) => {
    for (const [id, value] of [['fixture_predicate_off', 'off'], ['fixture_predicate_on', 'on']]) {
      await report(id, emit, async () => {
        await setOverride(client, value);
        const { rows } = await client.query('select public.signal_override_open() as allowed');
        requireCheck(rows.length === 1 && rows[0].allowed === false);
      });
    }
  });
  await transaction(async (client, seed) => {
    const id = await report('signal_setup', emit, () => seed());
    await report('permitted_update', emit, async () => {
      await setOverride(client, 'off');
      const { rows } = await client.query(`
        update public.signals set status = 'tp1_hit', highest_tp = 1 where id = $1
        returning status, highest_tp
      `, [id]);
      requireCheck(rows.length === 1 && rows[0].status === 'tp1_hit' && rows[0].highest_tp === 1);
    });
    const before = await signalState(client, id);
    requireCheck(before?.entry_price === 100);
    for (const [check, value] of [['levels_guard_off', 'off'], ['levels_guard_on', 'on']]) {
      await report(check, emit, async () => {
        await setOverride(client, value);
        return expectDenial(client,
          () => client.query('update public.signals set entry_price = 101 where id = $1 returning id', [id]),
          (error) => guardRejected(error, levels),
          async () => requireCheck(isDeepStrictEqual(await signalState(client, id), before)));
      });
    }
  });
  await transaction(async (client) => {
    await report('anon_acl', emit, () => checkAppAcl(client, 'anon'));
    await report('authenticated_acl', emit, async () => {
      await checkAppAcl(client, 'authenticated');
      await client.query('set local role authenticated');
      return expectDenial(client, () => client.query('select public.signal_override_open()'),
        (error) => error instanceof DatabaseError && error.code === '42501' && error.routine === 'aclcheck_error'
          && error.message === 'permission denied for function signal_override_open');
    });
  });
  for (const probe of audited) {
    await transaction((client, seed) => report(probe.id, emit, async () => {
      await verifyDefiner(client, config, probe);
      await setOverride(client, 'off');
      const id = await seed(probe.terminal);
      const before = await signalState(client, id);
      requireCheck(before !== null);
      const args = probe.changes
        ? [id, probe.changes, 'batch3 synthetic verification', 'validation']
        : [id, 'batch3 synthetic verification', 'validation'];
      const placeholders = probe.changes ? '$1::uuid, $2::jsonb, $3::text, $4::text' : '$1::uuid, $2::text, $3::text';
      return expectDenial(client,
        () => client.query(`select public.${probe.routine}(${placeholders})`, args),
        (error) => guardRejected(error, probe.guard, probe),
        async () => requireCheck(isDeepStrictEqual(await signalState(client, id), before)));
    }));
  }
}

async function catalogSnapshot(Client, config, expectedOid, signal, emit) {
  return usingSession(Client, config.admin, signal, emit, async (client) => {
    const oid = await verifyValidationDb(client, config.admin, config, expectedOid);
    const { rows } = await client.query(`
      select pg_catalog.to_jsonb(d) as entry,
        pg_catalog.shobj_description(d.oid, 'pg_database') as comment
      from pg_catalog.pg_database d order by d.oid
    `);
    requireCheck(rows.length > 0);
    return { oid, rows };
  });
}

async function runBatch3({ env, argv = [], Client, signal, readFile, listFiles,
  runFixtures = runFixtureChild, emit = (record) => console.log(JSON.stringify(record)) }) {
  let status = 1;
  try {
    const config = await report('configuration', emit, () => {
      requireCheck(argv.length === 0 && !Object.hasOwn(env, 'DOON_TEST_DB_NAME'));
      // Only the admin connection from this configuration is used for snapshots.
      return resolveValidationDb(env, { replay: true, database: 'doon_test', readFile });
    });
    const before = await report('catalog_before', emit, () => catalogSnapshot(Client, config, undefined, signal, emit));
    try {
      status = await runReplay({
        env, Client, signal, readFile, listFiles,
        log: () => {}, errorLog: () => {},
        runFixtures: async (args) => {
          // The authorization controls belong to the restricted fixture role; the admin list runs on its own.
          if (args.runner === 'admin') {
            await report('admin_fixture_suite', emit, async () => requireCheck(await runFixtures(args)));
            return true;
          }
          const fixtureConfig = resolveValidationDb(env, { database: args.database, readFile });
          await report('authorization_controls', emit,
            () => runControls({ Client, config: fixtureConfig, oid: args.oid, signal, emit }));
          signal?.throwIfAborted();
          await report('fixture_suite', emit, async () => requireCheck(await runFixtures(args)));
          return true;
        },
      });
      emit({ id: 'scratch_replay', status: status === 0 ? 'pass' : 'fail' });
    } finally {
      // Take the final snapshot after replay cleanup, including after a handled interrupt.
      await report('catalog_after', emit, async () => {
        const after = await catalogSnapshot(Client, config, before.oid, undefined, emit);
        requireCheck(isDeepStrictEqual(after.rows, before.rows));
      });
    }
  } catch {
    if (status !== 130) status = 1;
  }
  if (signal?.aborted) status = 130;
  emit({ id: 'batch3_verification', status: status === 0 ? 'pass' : 'fail' });
  return status;
}

if (require.main === module) {
  validationCli((signal) => runBatch3({
    env: process.env, argv: process.argv.slice(2), Client: require('pg').Client, signal,
  })).catch(() => {
    console.log(JSON.stringify({ id: 'driver_startup', status: 'fail' }));
    process.exitCode = 1;
  });
}

module.exports = { runBatch3 };
