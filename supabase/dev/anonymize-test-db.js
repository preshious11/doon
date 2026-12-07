// Removes personal data from the standing test database (doon_test) after production data has been restored into it.
//   node supabase/dev/anonymize-test-db.js
// Only runs on a database called doon_test or doon_replay_*. Emails, names, notes, push tokens and metadata are replaced; ids stay so the data still joins.
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
function env(n) {
  if (process.env[n]) return process.env[n];
  const l = fs.readFileSync(path.join(__dirname, '..', '..', '.env.local'), 'utf8').split(/\r?\n/).find((x) => x.startsWith(n + '='));
  return l ? l.slice(n.length + 1).trim() : undefined;
}
async function anonymize(c) {
  const who = (await c.query('select current_database() d')).rows[0].d;
  if (!/^doon_(test|replay_)/.test(who)) throw new Error(`refusing: "${who}" is not a test database`);
  await c.query("set session_replication_role = replica");
  const out = {};
  const run = async (name, sql) => { try { out[name] = (await c.query(sql)).rowCount; } catch (e) { out[name] = 'skipped: ' + e.message.slice(0, 60); } };
  await run('auth.users', "update auth.users set email = 'user' || substr(md5(id::text), 1, 8) || '@example.test', raw_user_meta_data = '{}'::jsonb");
  await run('profiles', "update profiles set display_name = null");
  await run('journal_entries', "update journal_entries set note = null");
  await run('push_tokens', "update push_tokens set token = 'ExponentPushToken[anon-' || substr(md5(id::text), 1, 8) || ']'");
  await run('push_deliveries', "update push_deliveries set token = 'ExponentPushToken[anon-' || substr(md5(id::text), 1, 8) || ']', message = jsonb_set(message, '{to}', to_jsonb('ExponentPushToken[anon]'::text))");
  await run('operator_settings', 'delete from operator_settings');
  await run('app_errors', 'delete from app_errors');
  return out;
}
module.exports = { anonymize };
if (require.main === module) {
  (async () => {
    const c = new Client({ host: env('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com', port: 5432, user: env('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd', password: env('SUPABASE_DB_PASSWORD'), database: 'doon_test', ssl: { rejectUnauthorized: false } });
    await c.connect();
    console.log(JSON.stringify(await anonymize(c)));
    await c.end();
  })().catch((e) => { console.error(e.message); process.exit(1); });
}
