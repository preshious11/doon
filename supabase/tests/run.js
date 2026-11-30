// Database tests. Every file in this folder runs inside a transaction that is rolled back, so nothing is kept.
// A test passes when its plpgsql `assert` statements all hold. Usage: npm run test:db
// Reads SUPABASE_DB_PASSWORD (and optionally SUPABASE_DB_HOST / SUPABASE_DB_USER) from the environment or .env.local.
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

function env(name) {
  if (process.env[name]) return process.env[name];
  const file = path.join(__dirname, '..', '..', '.env.local');
  if (!fs.existsSync(file)) return undefined;
  const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((l) => l.startsWith(`${name}=`));
  return line ? line.slice(name.length + 1).trim() : undefined;
}

// These tests insert, update and delete rows (and roll them back). They run ONLY on a test database, never on the production project.
// Build it with: node supabase/dev/replay.js --name doon_test --keep   (replays every migration into a database called doon_test).
const TEST_DB = process.env.DOON_DB || 'doon_test';
if (!/^doon_(test|replay_)[a-z0-9_]*$/.test(TEST_DB)) {
  console.error(`Refusing to run: "${TEST_DB}" is not a test database. The database tests only run on a database whose name starts with doon_test or doon_replay_.`);
  process.exit(2);
}

(async () => {
  const client = new Client({
    host: env('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com',
    port: 5432,
    user: env('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd',
    password: env('SUPABASE_DB_PASSWORD'),
    database: TEST_DB,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  const who = (await client.query('select current_database() as name')).rows[0].name;
  if (who !== TEST_DB || !/^doon_(test|replay_)/.test(who)) {
    console.error(`Refusing to run: connected to "${who}", which is not a test database.`);
    await client.end();
    process.exit(2);
  }
  // Never leave a session behind: the server drops it if it sits idle inside a test transaction, and gives up on locks instead of waiting for ever.
  await client.query("set idle_in_transaction_session_timeout = '60s'");
  await client.query("set lock_timeout = '30s'");
  const close = async () => {
    try {
      await client.query('rollback');
    } catch {}
    try {
      await client.end();
    } catch {}
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => close().finally(() => process.exit(130)));
  process.on('uncaughtException', (e) => {
    console.error(e.message);
    close().finally(() => process.exit(1));
  });
  const files = fs.readdirSync(__dirname).filter((f) => f.endsWith('.sql')).sort();
  let failed = 0;
  for (const file of files) {
    const sql = fs.readFileSync(path.join(__dirname, file), 'utf8');
    // One test per `-- test:` marker so each failure names itself.
    const parts = sql.split(/^-- test: /m).slice(1);
    for (const part of parts) {
      const [title, ...rest] = part.split('\n');
      await client.query('begin');
      const skipped = [];
      const onNotice = (n) => {
        if (String(n.message).startsWith('SKIPPED')) skipped.push(n.message);
      };
      client.on('notice', onNotice);
      try {
        await client.query(rest.join('\n'));
        console.log(`  ok    ${file}: ${title.trim()}`);
        skipped.forEach((m) => console.log(`  skip  ${file}: ${m}`));
      } catch (e) {
        failed += 1;
        console.log(`  FAIL  ${file}: ${title.trim()}\n        ${e.message}`);
      }
      client.off('notice', onNotice);
      await client.query('rollback');
    }
  }
  await close();
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
