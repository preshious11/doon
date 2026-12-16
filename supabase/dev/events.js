// Admin script to list, add, and remove economic_events.
// Usage:
//   node supabase/dev/events.js list
//   node supabase/dev/events.js add "<name>" <date YYYY-MM-DD> <time HH:MM> <impact> <source_url> [classes csv]
//   node supabase/dev/events.js remove <id>
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { check, record } = require('./prod-gate.js');

function env(name) {
  if (process.env[name]) return process.env[name];
  const file = path.join(__dirname, '..', '..', '.env.local');
  if (!fs.existsSync(file)) return undefined;
  const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((l) => l.startsWith(`${name}=`));
  return line ? line.slice(name.length + 1).trim() : undefined;
}

(async () => {
  await check({ operation: 'events', expectedMb: 0.1 });
  const [cmd, ...args] = process.argv.slice(2);
  const client = new Client({
    host: env('SUPABASE_DB_HOST') || 'aws-1-eu-west-1.pooler.supabase.com',
    port: 5432,
    user: env('SUPABASE_DB_USER') || 'postgres.etiqisoxcvfiokptdfyd',
    password: env('SUPABASE_DB_PASSWORD'),
    database: 'postgres',
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  try {
    if (cmd === 'list') {
      const { rows } = await client.query(`
        select id, name, impact, local_date, local_time, local_tz, scheduled_at_utc, affected_classes, source_url
        from economic_events order by scheduled_at_utc
      `);
      if (rows.length === 0) console.log('No economic events.');
      rows.forEach((r) => {
        console.log(`${r.id}  ${r.local_date.toISOString().slice(0, 10)} ${r.local_time} (${r.local_tz}) -> ${new Date(r.scheduled_at_utc).toISOString()}  [${r.impact}] ${r.name}`);
      });
    } else if (cmd === 'add' && args.length >= 5) {
      const [name, localDate, localTime, impact, sourceUrl, classesCsv] = args;
      const classes = (classesCsv || 'forex,stock,index,commodity,crypto').split(',').map((s) => s.trim()).filter(Boolean);
      const { rows: [row] } = await client.query(
        `insert into economic_events (name, country, impact, local_date, local_time, local_tz, scheduled_at_utc, source_url, affected_classes)
         values ($1, 'US', $2, $3, $4, 'America/New_York', now(), $5, $6::asset_class[]) returning id, scheduled_at_utc`,
        [name, impact, localDate, localTime, sourceUrl, classes],
      );
      console.log(`Added ${row.id} (UTC: ${new Date(row.scheduled_at_utc).toISOString()})`);
    } else if (cmd === 'remove' && args[0]) {
      const res = await client.query('delete from economic_events where id = $1', [args[0]]);
      console.log(res.rowCount ? `Removed ${args[0]}` : 'Not found.');
    } else {
      console.log('Usage: list | add "<name>" <YYYY-MM-DD> <HH:MM> <low|medium|high> <source_url> [classes] | remove <id>');
      process.exitCode = 1;
    }
  } finally {
    record('events', 100 * 1024); // ~0.1 MB: reads/writes economic_events table
    await client.end();
  }
})();
