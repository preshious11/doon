const fs = require('node:fs');
const tls = require('node:tls');
const net = require('node:net');
const { demand, hash } = require('./contract.cjs');

function connection(a, env, kind = 'migration') {
  demand(env.NODE_TLS_REJECT_UNAUTHORIZED !== '0' && !Object.keys(env).some(k => /^PG(?:HOST|PORT|USER|PASSWORD|DATABASE|SERVICE|SSLMODE|SSLROOTCERT|SSLCERT|SSLKEY|OPTIONS)/.test(k)), 'unsafe_connection_override');
  const d = a.database;
  demand(d && typeof d.host === 'string' && /^[a-z0-9.-]+$/.test(d.host) && !net.isIP(d.host) && !d.host.includes('pooler'), 'direct_database_host_required');
  demand(d.host === 'db.' + a.projectRef + '.supabase.co' || (a.environment === 'staging' && d.host.endsWith('.staging.internal')), 'database_host_mismatch');
  demand(Number.isInteger(d.port) && d.port > 0 && d.port < 65536 && /^[a-z_][a-z0-9_]*$/.test(d.name), 'database_identity_required');
  const user = d[kind + 'Role'];
  demand(typeof user === 'string' && /^doon_[a-z0-9_]+$/.test(user), 'restricted_role_required');
  demand(new Set([d.migrationRole, d.backupRole]).size === 2, 'separate_roles_required');
  demand(/^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(d.fingerprint256), 'certificate_pin_required');
  const password = env[kind === 'backup' ? 'DOON_BACKUP_PASSWORD' : 'DOON_DEPLOY_PASSWORD'];
  demand(typeof password === 'string' && password.length >= 16, 'database_credential_required');
  demand(d[kind + 'CredentialSha256'] === hash(password), 'credential_scope_mismatch');
  const ssl = { rejectUnauthorized: true, servername: d.host, checkServerIdentity: (_host, cert) =>
    tls.checkServerIdentity(d.host, cert) || (cert.fingerprint256 === d.fingerprint256 ? undefined : new Error('certificate_mismatch')) };
  if (d.caFile) { ssl.ca = fs.readFileSync(d.caFile, 'utf8'); tls.createSecureContext({ ca: ssl.ca }); }
  return { host: d.host, port: d.port, database: d.name, user, password, ssl, connectionTimeoutMillis: 10000 };
}
async function identity(client, a, role) {
  // The independent NOLOGIN owner provisions this schema and grants SELECT only.
  const { rows } = await client.query(`select i.environment, i.project_ref, i.cluster_identity,
    current_database() as database, current_user as role,
    r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolreplication as privileged, r.rolbypassrls as bypass,
    pg_has_role(current_user,c.relowner,'MEMBER') as owns_identity,
    o.rolcanlogin as owner_login,
    has_table_privilege(current_user,'doon_release.identity','INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER') as mutable_identity,
    has_schema_privilege(current_user,'doon_release','CREATE') as mutable_schema,
    pg_has_role(current_user,d.datdba,'MEMBER') as owns_database
    from doon_release.identity i join pg_roles r on r.rolname=current_user
    join pg_class c on c.oid='doon_release.identity'::regclass
    join pg_roles o on o.oid=c.relowner join pg_database d on d.datname=current_database()`);
  demand(rows.length === 1, 'target_identity_missing');
  const r = rows[0];
  demand(r.environment === a.environment && r.project_ref === a.projectRef && r.cluster_identity === a.clusterIdentity && r.database === a.database.name && r.role === role,
    'target_identity_mismatch');
  demand(!r.privileged && !r.owns_identity && !r.owner_login && !r.mutable_identity && !r.mutable_schema && !r.owns_database, 'target_privileges_unsafe');
  demand(!r.bypass || role === a.database.backupRole, 'migration_rls_bypass_forbidden');
  if (role === a.database.migrationRole) {
    const { rows: [ledger] } = await client.query(`select c.relowner=(select relowner from pg_class where oid='doon_release.identity'::regclass) as independent_owner,
      has_table_privilege(current_user,'doon_release.migrations','UPDATE,DELETE,TRUNCATE,TRIGGER') as mutable
      from pg_class c where c.oid='doon_release.migrations'::regclass`);
    demand(ledger?.independent_owner === true && ledger.mutable === false, 'migration_ledger_not_protected');
  }
  const socket = client.connection?.stream;
  demand(socket?.encrypted === true && socket.authorized === true && socket.getPeerCertificate().fingerprint256 === a.database.fingerprint256, 'tls_not_verified');
}
module.exports = { connection, identity };
