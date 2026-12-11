const fs = require('node:fs');
const tls = require('node:tls');
const { isIP } = require('node:net');
const { Client } = require('pg');

function monitorConfig(env) {
  const { DOON_MONITOR_HOST: host, DOON_MONITOR_PORT: port, DOON_MONITOR_DATABASE: database,
    DOON_MONITOR_PASSWORD: password, DOON_MONITOR_CA_FILE: ca } = env;
  if (!host || isIP(host) || !/^(?:[a-z0-9-]+\.)*[a-z0-9-]+$/i.test(host) ||
      !/^\d+$/.test(port || '') || Number(port)<1 || Number(port)>65535 ||
      !database || !password || env.NODE_TLS_REJECT_UNAUTHORIZED==='0' ||
      (env.PGSSLMODE && env.PGSSLMODE!=='verify-full') || env.PGOPTIONS || env.PGSERVICE) {
    throw new Error('Invalid operator configuration');
  }
  return { host, port:Number(port), database, user:'doon_monitor', password,
    connectionTimeoutMillis:5000, statement_timeout:10000, options:'-c default_transaction_read_only=on -c search_path=pg_catalog,doon_reporting',
    ssl:{rejectUnauthorized:true,servername:host,checkServerIdentity:(_,cert)=>tls.checkServerIdentity(host,cert),
      ...(ca ? {ca:fs.readFileSync(ca)} : {})} };
}

async function report(query) {
  let db;
  try {
    db=new Client(monitorConfig(process.env));
    db.on('error', () => { process.exitCode = 1; });
    await db.connect();
    const {rows}=await db.query(`select current_user='doon_monitor' and session_user=current_user
      and not (rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls)
      and not exists(select from pg_auth_members where member=r.oid)
      and not has_database_privilege(current_database(),'CREATE,TEMP')
      and has_schema_privilege('doon_reporting','USAGE')
      and not exists(select from pg_namespace where nspname not in ('pg_catalog','information_schema','doon_reporting')
        and nspname not like 'pg_toast%' and has_schema_privilege(oid,'USAGE'))
      and not exists(select from pg_namespace where nspname not like 'pg_temp_%' and has_schema_privilege(oid,'CREATE'))
      and not exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace where
        n.nspname not like 'pg_%' and n.nspname<>'information_schema' and c.relkind in ('r','p','v','f') and
        (has_any_column_privilege(c.oid,'INSERT,UPDATE') or has_table_privilege(c.oid,'DELETE,TRUNCATE,TRIGGER')))
      as permitted from pg_roles r where rolname=current_user`);
    if (!rows[0]?.permitted) throw new Error('Unsafe role');
    await query(db);
  } catch { console.error('Operator report unavailable'); process.exitCode=1; }
  finally { if (db) await db.end().catch(()=>{}); }
}
module.exports={monitorConfig,report};
