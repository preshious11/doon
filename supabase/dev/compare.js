// Compares production with a replayed database (see replay.js --keep) and lists what production has that the migrations do not
// create, and the other way round. Covers tables and columns, indexes, constraints, functions (by body), triggers, policies, views,
// scheduled jobs, grants, and the reference data the app depends on.
//   node supabase/dev/compare.js <replayed database name>
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Client } = require('pg');
const { check, record } = require('./prod-gate.js');

function env(name) {
  if (process.env[name]) return process.env[name];
  const file = path.join(__dirname, '..', '..', '.env.local');
  if (!fs.existsSync(file)) return undefined;
  const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((l) => l.startsWith(`${name}=`));
  return line ? line.slice(name.length + 1).trim() : undefined;
}
const base = {
  host: env('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com',
  port: 5432,
  user: env('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd',
  password: env('SUPABASE_DB_PASSWORD'),
  ssl: { rejectUnauthorized: false },
};

const md5 = (s) => crypto.createHash('md5').update(String(s)).digest('hex').slice(0, 10);

const QUERIES = {
  columns: `select table_name||'.'||column_name||' '||data_type||' null='||is_nullable||' default='||coalesce(regexp_replace(column_default,'\\s+',' ','g'),'') k
            from information_schema.columns where table_schema='public' order by 1`,
  indexes: `select tablename||' '||indexname k from pg_indexes where schemaname='public' order by 1`,
  constraints: `select conrelid::regclass||' '||conname||' '||contype k from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname='public' order by 1`,
  functions: `select p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||md5(replace(p.prosrc,chr(13),'')) k from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' order by 1`,
  triggers: `select event_object_table||' '||trigger_name||' '||event_manipulation k from information_schema.triggers where trigger_schema='public' order by 1`,
  policies: `select tablename||' '||policyname||' '||cmd||' '||roles::text||' '||coalesce(qual,'')||' '||coalesce(with_check,'') k from pg_policies where schemaname='public' order by 1`,
  views: `select table_name||' '||md5(view_definition) k from information_schema.views where table_schema='public' order by 1`,
  cron: `select jobname||' | '||schedule||' | '||regexp_replace(command,'\\s+',' ','g') k from cron.job order by 1`,
  rls: `select relname||' rls='||relrowsecurity k from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and relkind='r' order by 1`,
  grants: `select table_name||' '||grantee||' '||privilege_type k from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated') order by 1`,
  fn_exec: `select p.proname||' '||coalesce((select string_agg(distinct r.rolname,',' order by r.rolname) from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a join pg_roles r on r.oid=a.grantee where a.privilege_type='EXECUTE' and r.rolname in ('anon','authenticated','public','service_role')),'') k from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' order by 1`,
  publication: `select tablename k from pg_publication_tables where pubname='supabase_realtime' order by 1`,
};

// Reference data the app depends on. Row-level hashes, so a changed value shows up.
const DATA = {
  assets: `select symbol||' '||asset_class||' kind='||kind||' provider='||coalesce(quote_provider,'')||' qs='||coalesce(quote_symbol,'')||' tv='||coalesce(tv_symbol,'')||' kw='||coalesce(news_keywords::text,'') k from assets order by symbol`,
  platforms: `select slug||' '||name||' '||coalesce(markets::text,'')||' active='||is_active k from platforms order by slug`,
  experience_levels: `select id::text||' '||label k from experience_levels order by 1`,
  lessons: `select md5(title||coalesce(level,'')||coalesce(url,'')) k from lessons order by 1`,
  vetting_settings: `select key||' '||coalesce(asset_class::text,'-')||' '||value k from vetting_settings order by 1`,
  alert_settings: `select key||' '||coalesce(asset_class::text,'-')||' '||value k from alert_settings order by 1`,
  provider_limits: `select provider||' '||per_minute||' '||per_day||' '||reserve_pct||' ttl='||coalesce(ttl_minutes::text,'') k from provider_limits order by 1`,
  tier_intervals: `select tier||' '||minutes k from tier_intervals order by 1`,
  ai_prompts: `select key||' v'||version||' active='||is_active||' '||md5(text) k from ai_prompts order by 1`,
  app_copy: `select key||' '||locale||' '||md5(text)||' max='||max_len k from app_copy order by 1`,
  app_flags: `select key||' '||value k from app_flags order by 1`,
  news_sources: `select name||' '||coalesce(url,'') k from sources order by 1`,
  us_market_holidays: `select day::text k from us_market_holidays order by 1`,
};

// Production is only read. The rebuilt database lives on the local validation server.
async function run(db, queries, local = false) {
  const c = local ? await require('./local-scratch').localScratchClient(Client, db) : new Client({ ...base, database: db });
  await c.connect();
  const out = {};
  for (const [name, sql] of Object.entries(queries)) {
    try {
      out[name] = (await c.query(sql)).rows.map((r) => r.k);
    } catch (e) {
      out[name] = [`(could not read: ${e.message.slice(0, 80)})`];
    }
  }
  await c.end();
  return out;
}

(async () => {
  await check({ operation: 'compare', expectedMb: 5 });
  const replay = process.argv[2];
  if (!replay) throw new Error('usage: node supabase/dev/compare.js <replayed database name>');
  const queries = { ...QUERIES, ...Object.fromEntries(Object.entries(DATA).map(([k, v]) => [`data:${k}`, v])) };
  const [prod, rebuilt] = await Promise.all([run('postgres', queries), run(replay, queries, true)]);
  let total = 0;
  for (const name of Object.keys(queries)) {
    const a = new Set(prod[name]);
    const b = new Set(rebuilt[name]);
    const onlyProd = [...a].filter((x) => !b.has(x));
    const onlyReplay = [...b].filter((x) => !a.has(x));
    if (!onlyProd.length && !onlyReplay.length) continue;
    total += onlyProd.length + onlyReplay.length;
    console.log(`\n## ${name}: ${onlyProd.length} only in production, ${onlyReplay.length} only in the rebuilt database`);
    onlyProd.slice(0, 25).forEach((x) => console.log(`  PROD   ${x.slice(0, 200)}`));
    if (onlyProd.length > 25) console.log(`  ... ${onlyProd.length - 25} more`);
    onlyReplay.slice(0, 25).forEach((x) => console.log(`  REBUILT ${x.slice(0, 200)}`));
    if (onlyReplay.length > 25) console.log(`  ... ${onlyReplay.length - 25} more`);
  }
  record('compare', 5 * 1024 * 1024); // ~5 MB: reads full schema metadata from production and local replica
  console.log(`\n${total === 0 ? 'No differences.' : `${total} difference(s).`}`);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
