const fs = require('node:fs');
const dns = require('node:dns');
const net = require('node:net');
const tls = require('node:tls');
const { X509Certificate } = require('node:crypto');

const ADMIN_DATABASE = 'doon_validation_admin';
const FIXTURE_SCHEMA = 'doon_fixture_helpers';
const PRODUCTION_PROJECT = 'etiqisoxcvfiokptdfyd';
const LOCAL_HOST = 'localhost';
const LEGACY_SETTINGS = [
  'DOON_DB', 'DOON_TEST_DB_MODE', 'DOON_TEST_DB_HOST', 'DOON_TEST_DB_PORT',
  'DOON_TEST_DB_USER', 'DOON_TEST_DB_IDENTITY', 'DOON_TEST_DB_CA_FILE',
  'PGHOST', 'PGHOSTADDR', 'PGPORT', 'PGUSER', 'PGPASSWORD', 'PGDATABASE', 'PGSERVICE',
  'PGSERVICEFILE', 'PGSSLMODE', 'PGSSLROOTCERT', 'PGSSLCERT', 'PGSSLKEY', 'PGOPTIONS',
];

class ValidationError extends Error {}

function reportValidationFailure(log, error) {
  log(error instanceof ValidationError ? error.message : 'Database validation failed. Raw diagnostics suppressed.');
}

function required(env, key) {
  if (typeof env[key] !== 'string' || !env[key].trim()) throw new ValidationError(key + ' is required');
  return env[key];
}

function validateDatabase(name) {
  if (typeof name !== 'string' || name !== name.trim() || name.length > 63
      || !/^(?:doon_test|doon_replay_(?!retired_)[a-z0-9_]+)$/.test(name)) {
    throw new ValidationError('Invalid validation database name');
  }
  return name;
}

function resolveValidationDb(env, { replay = false, owner = false, database, readFile = fs.readFileSync } = {}) {
  if (LEGACY_SETTINGS.some((key) => Object.hasOwn(env, key)) || env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    throw new ValidationError('Remove legacy PostgreSQL settings and TLS overrides before validation');
  }
  const approvalFile = required(env, 'DOON_TEST_DB_APPROVAL_FILE');
  let approval;
  try {
    approval = JSON.parse(readFile(approvalFile, 'utf8'));
  } catch {
    throw new ValidationError('Cannot read the owner-approved validation configuration');
  }
  const { host, port, fixtureRole, replayRole, migrationRole, markerOwner, identity, fingerprint256, caFile } = approval ?? {};
  const roles = [fixtureRole, replayRole, migrationRole, markerOwner];
  const dnsName = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  const numericAddress = /^(?:0x[0-9a-f]+|[0-9]+)(?:\.(?:0x[0-9a-f]+|[0-9]+))*$/;
  if (typeof host !== 'string' || host !== host.trim() || host.length > 253 || net.isIP(host)
      || numericAddress.test(host) || !dnsName.test(host)
      || !Number.isInteger(port) || port < 1 || port > 65535
      || new Set(roles).size !== roles.length || roles.some((role) => typeof role !== 'string'
        || role !== role.trim() || !/^[a-z_][a-z0-9_]{0,62}$/.test(role)
        || /^(postgres|supabase_.*|pg_.*|service_role|anon|authenticated)$/.test(role))
      || typeof identity !== 'string' || identity !== identity.trim()
      || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(identity)
      || typeof fingerprint256 !== 'string' || fingerprint256 !== fingerprint256.trim()
      || !/^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(fingerprint256)) {
    throw new ValidationError('Invalid owner-approved validation configuration');
  }
  if ([host, ...roles].some((value) => value.includes(PRODUCTION_PROJECT))
      || /(?:^|\.)pooler\.supabase\.com$/.test(host)) {
    throw new ValidationError('Production projects and shared Supabase poolers are refused');
  }
  if (host !== LOCAL_HOST) {
    throw new ValidationError('Validation runs only on a local server; non-local hosts are refused');
  }

  const ssl = {
    rejectUnauthorized: true,
    servername: host,
    checkServerIdentity: (_servername, cert) => tls.checkServerIdentity(host, cert)
      ?? (cert.fingerprint256 === fingerprint256 ? undefined : new Error('Unapproved validation certificate')),
  };
  if (caFile !== undefined) {
    try {
      if (typeof caFile !== 'string' || !caFile.trim()) throw new Error();
      ssl.ca = readFile(caFile, 'utf8');
      const certificates = ssl.ca.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
      if (!certificates?.length) throw new Error();
      for (const certificate of certificates) new X509Certificate(certificate);
      tls.createSecureContext({ ca: ssl.ca });
    } catch {
      throw new ValidationError('Cannot load the approved validation CA');
    }
  }

  if (database !== undefined && Object.hasOwn(env, 'DOON_TEST_DB_NAME') && env.DOON_TEST_DB_NAME !== database) {
    throw new ValidationError('DOON_TEST_DB_NAME conflicts with the replay database');
  }
  const name = validateDatabase(database ?? required(env, 'DOON_TEST_DB_NAME'));
  const base = { host, port, ssl, connectionTimeoutMillis: 5000, lock_timeout: 5000,
    statement_timeout: 30000, query_timeout: 35000, idle_in_transaction_session_timeout: 60000 };
  // The admin runner connects as the migration login, which owns every object in the scratch database.
  const ownerSession = owner ? {
    ...base, database: name, user: migrationRole, password: required(env, 'DOON_TEST_DB_MIGRATION_PASSWORD'),
  } : undefined;
  const fixture = owner ? undefined
    : { ...base, database: name, user: fixtureRole, password: required(env, 'DOON_TEST_DB_PASSWORD') };
  const admin = replay ? {
    ...base, database: ADMIN_DATABASE, user: replayRole, password: required(env, 'DOON_TEST_DB_REPLAY_PASSWORD'),
  } : undefined;
  const migration = replay ? {
    ...base, database: name, user: migrationRole, password: required(env, 'DOON_TEST_DB_MIGRATION_PASSWORD'),
  } : undefined;
  if (admin && new Set([fixture.password, admin.password, migration.password]).size !== 3) {
    throw new ValidationError('Fixture, lifecycle and migration passwords must differ');
  }
  return { fixture, owner: ownerSession, admin, migration, fixtureRole, replayRole, migrationRole, markerOwner, marker: 'doon-validation:' + identity };
}

// The approved name must also resolve to loopback addresses only, so a changed hosts file cannot redirect a run.
async function assertLocalServer(host, lookup = dns.promises.lookup) {
  let addresses;
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    throw new ValidationError('Cannot resolve the local validation server');
  }
  const loopback = ({ address, family }) => (family === 4 ? /^127\./.test(address) : address === '::1');
  if (!Array.isArray(addresses) || !addresses.length || !addresses.every(loopback)) {
    throw new ValidationError('Validation runs only on a local server; non-local hosts are refused');
  }
}

async function verifyValidationDb(client, expected, config, expectedOid) {
  const { rows } = await client.query(`
    select d.datname as database, d.oid::text as oid, pg_catalog.pg_get_userbyid(d.datdba) as owner,
           current_user as role, session_user as login,
           o.rolname as "markerOwner", not o.rolcanlogin as "markerOwnerNoLogin",
           pg_catalog.shobj_description(a.oid, 'pg_database') as marker,
           f.rolcanlogin and f.rolbypassrls and r.rolcanlogin and r.rolcreatedb and m.rolcanlogin
             and not (f.rolcreatedb or m.rolcreatedb or m.rolbypassrls or r.rolbypassrls)
             and not (app.rolcanlogin or app.rolbypassrls or app.rolcreatedb)
             and pg_catalog.pg_has_role(f.oid, app.oid, 'MEMBER')
             and not pg_catalog.pg_has_role(f.oid, app.oid, 'USAGE')
             and not exists (
               select 1 from pg_catalog.pg_auth_members am
               where am.member in (r.oid, m.oid, app.oid)
                  or (am.member = f.oid and (am.roleid <> app.oid or am.admin_option))
             )
             and not exists (
               select 1 from pg_catalog.pg_roles p where p.oid in (f.oid, r.oid, m.oid, app.oid)
                 and (p.rolsuper or p.rolcreaterole or p.rolreplication)
             ) and not exists (
               select 1 from pg_catalog.pg_database owned where owned.datdba in (f.oid, m.oid, app.oid)
             ) as "rolesRestricted"
      from pg_catalog.pg_database d
      join pg_catalog.pg_database a on a.datname = $1
      join pg_catalog.pg_roles o on o.oid = a.datdba
      join pg_catalog.pg_roles f on f.rolname = $2
      join pg_catalog.pg_roles r on r.rolname = $3
      join pg_catalog.pg_roles m on m.rolname = $4
      join pg_catalog.pg_roles app on app.rolname = 'authenticated'
     where d.datname = pg_catalog.current_database()
  `, [ADMIN_DATABASE, config.fixtureRole, config.replayRole, config.migrationRole]);
  const [target] = rows;
  if (rows.length !== 1 || target.database !== expected.database || target.role !== expected.user
      || typeof target.oid !== 'string' || !/^[1-9][0-9]*$/.test(target.oid)
      || target.login !== expected.user || target.marker !== config.marker
      || target.markerOwner !== config.markerOwner || target.markerOwnerNoLogin !== true
      || target.rolesRestricted !== true || (expectedOid !== undefined && target.oid !== expectedOid)
      || (expected.database !== ADMIN_DATABASE && target.owner !== config.replayRole)) {
    throw new ValidationError('Database identity, marker ownership or validation role permissions did not match');
  }
  return target.oid;
}

async function verifyFixturePrivileges(client, config) {
  const { rows: [access] } = await client.query(`
    with calendar(relation, allowed_columns) as (
      values ('public.us_market_holidays'::regclass, array['day']::name[]),
             ('public.us_market_early_closes'::regclass, array['day', 'close_time']::name[])
    ), routines(signature) as (
      values ('public.build_candidate_facts(public.signal_candidates)'::regprocedure),
             ('public.timeframe_label(public.timeframe)'::regprocedure)
    ), signal_override as (
      select p.oid, p.proowner, p.proacl from pg_catalog.pg_proc p
      where p.oid = 'public.signal_override_open()'::regprocedure
    )
    select pg_catalog.pg_my_temp_schema() = 0 and not exists (
      select 1 from pg_catalog.pg_roles r where r.rolname in ($1, 'authenticated', 'anon') and (
        pg_catalog.has_database_privilege(r.oid, pg_catalog.current_database(), 'CREATE,TEMP')
        or exists (select 1 from pg_catalog.pg_namespace n
          where (n.nspname <> $2 or r.rolname <> $1) and pg_catalog.has_schema_privilege(r.oid, n.oid, 'CREATE'))
      )
    ) and pg_catalog.has_schema_privilege($1::name, $2::text, 'USAGE')
      and pg_catalog.has_schema_privilege($1::name, $2::text, 'CREATE') as "fixtureRestricted",
    not exists (
      select 1 from calendar c
      where pg_catalog.has_table_privilege($1::name, c.relation, 'SELECT')
         or exists (
           select 1 from unnest(c.allowed_columns) as allowed(column_name)
           where not pg_catalog.has_column_privilege($1::name, c.relation, allowed.column_name, 'SELECT')
         )
         or exists (
           select 1 from pg_catalog.pg_attribute a
           where a.attrelid = c.relation and a.attnum > 0 and not a.attisdropped
             and a.attname <> all(c.allowed_columns)
             and pg_catalog.has_column_privilege($1::name, c.relation, a.attnum, 'SELECT')
         )
    ) as "fixtureCalendarScoped",
    not exists (
      select 1 from calendar c
      cross join (values ('anon'::name), ('authenticated'::name)) as app(role_name)
      where pg_catalog.has_table_privilege(app.role_name, c.relation, 'SELECT')
         or pg_catalog.has_any_column_privilege(app.role_name, c.relation, 'SELECT')
    ) as "appCalendarPrivate",
    not exists (
      select 1 from routines
      where not pg_catalog.has_function_privilege($1::name, signature, 'EXECUTE')
         or pg_catalog.has_function_privilege('anon'::name, signature, 'EXECUTE')
         or pg_catalog.has_function_privilege('authenticated'::name, signature, 'EXECUTE')
    ) as "fixtureFactsScoped",
    exists (
      select 1 from signal_override g
      where pg_catalog.has_function_privilege($1::name, g.oid, 'EXECUTE')
        and not pg_catalog.has_function_privilege('anon'::name, g.oid, 'EXECUTE')
        and not pg_catalog.has_function_privilege('authenticated'::name, g.oid, 'EXECUTE')
        and not exists (
          select 1 from pg_catalog.aclexplode(coalesce(g.proacl, pg_catalog.acldefault('f', g.proowner))) acl
          where acl.grantee = 0 and acl.privilege_type = 'EXECUTE'
        )
    ) as "fixtureSignalOverrideScoped"
  `, [config.fixtureRole, FIXTURE_SCHEMA]);
  if (access?.fixtureRestricted !== true) throw new ValidationError('Fixture database or schema permissions did not match');
  if (access.fixtureCalendarScoped !== true) throw new ValidationError('Fixture calendar permissions did not match');
  if (access.appCalendarPrivate !== true) throw new ValidationError('Application calendar permissions did not match');
  if (access.fixtureFactsScoped !== true) throw new ValidationError('Fixture candidate facts permissions did not match');
  if (access.fixtureSignalOverrideScoped !== true) throw new ValidationError('Fixture signal override permissions did not match');
}

async function verifyMigrationOwnership(client, config) {
  const { rows: [ownership] } = await client.query(`
    select not exists (
      select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      join pg_catalog.pg_roles owner on owner.oid = p.proowner
      where n.nspname not in ('pg_catalog', 'information_schema')
        and (owner.rolname = $1 or (p.prosecdef and owner.rolname <> $2))
    ) and not exists (
      select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public', 'auth', 'cron', 'net', 'vault', 'extensions')
        and c.relowner <> $2::regrole
    ) and exists (
      select 1 from pg_catalog.pg_proc p
      where p.oid = pg_catalog.to_regprocedure('public.signal_override_open()')
        and p.proowner = $2::regrole and not p.prosecdef and p.proconfig is null
    ) as "ownersRestricted"
  `, [config.replayRole, config.migrationRole]);
  if (ownership?.ownersRestricted !== true) throw new ValidationError('Scratch function ownership did not match');
}

// Idempotent, bounded shutdown. pg closes the socket immediately when a query is active.
function validationSession(Client, connection, signal, onCloseError) {
  const client = new Client(connection);
  let closing;
  const close = () => {
    if (!closing) {
      let deadline;
      closing = Promise.race([
        Promise.resolve().then(() => client.end()).then(() => true, (error) => {
          onCloseError?.(error);
          return false;
        }),
        new Promise((resolve) => { deadline = setTimeout(() => resolve(false), 2000); }),
      ]).then((closed) => {
        if (!closed) client.connection?.stream?.destroy();
        return closed;
      }).finally(() => {
        clearTimeout(deadline);
        signal?.removeEventListener('abort', onAbort);
      });
    }
    return closing;
  };
  const onAbort = () => { void close(); };
  client.on('error', onAbort);
  signal?.addEventListener('abort', onAbort, { once: true });
  return { client, close };
}

async function validationCli(run) {
  const controller = new AbortController();
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  const interrupt = () => controller.abort();
  for (const signal of signals) process.on(signal, interrupt);
  try {
    process.exitCode = await run(controller.signal);
  } finally {
    for (const signal of signals) process.off(signal, interrupt);
  }
}

module.exports = {
  ADMIN_DATABASE, FIXTURE_SCHEMA, LOCAL_HOST, ValidationError, assertLocalServer, reportValidationFailure, resolveValidationDb, validateDatabase,
  verifyValidationDb, verifyFixturePrivileges, verifyMigrationOwnership, validationSession, validationCli,
};
