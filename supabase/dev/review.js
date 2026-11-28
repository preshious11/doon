// Review queue for candidate signals. Nothing is published until a person approves it here.
//   node supabase/dev/review.js list
//   node supabase/dev/review.js approve <candidate id> <your name>
//   node supabase/dev/review.js reject <candidate id> <your name> <reason...>
// Needs SUPABASE_DB_PASSWORD (read from .env.local if not set) and the `pg` package.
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

(async () => {
  const [command, id, who, ...reason] = process.argv.slice(2);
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
    if (command === 'list') {
      const { rows } = await client.query(
        'select q.*, c.ai_text, c.ai_status, c.ai_version, c.ai_edited_by from review_queue q join signal_candidates c on c.id = q.id',
      );
      if (rows.length === 0) console.log('Nothing is waiting for review.');
      rows.forEach((r) =>
        console.log(`${r.id}\n  ${r.symbol} ${r.timeframe} ${r.direction.toUpperCase()} (${r.rule})  entry ${r.entry_price}  SL ${r.stop_loss}  TP ${r.tp1} / ${r.tp2} / ${r.tp3}  R:R at TP2 ${r.reward_to_risk_tp2}\n  Text (${r.ai_status}${r.ai_version ? `, prompt v${r.ai_version}` : ''}${r.ai_edited_by ? `, edited by ${r.ai_edited_by}` : ''}):\n  ${r.ai_text || r.rationale}\n`),
      );
    } else if (command === 'approve' && id && who) {
      await client.query('select approve_candidate($1, $2)', [id, who]);
      console.log('Approved. The publisher turns it into an active signal within a minute.');
    } else if (command === 'edit' && id && who && reason.length) {
      // The words after the name are the new explanation. It is saved as written and published with the signal.
      await client.query("update signal_candidates set ai_text = $1, ai_status = 'done', ai_edited_by = $2 where id = $3 and status = 'pending'", [reason.join(' '), who, id]);
      console.log('Text saved. Approve the candidate to publish it.');
    } else if (command === 'reject' && id && who && reason.length) {
      await client.query('select reject_candidate($1, $2, $3)', [id, who, reason.join(' ')]);
      console.log('Rejected.');
    } else {
      console.log('Usage: list | approve <id> <name> | reject <id> <name> <reason> | edit <id> <name> <new text>');
      process.exitCode = 1;
    }
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
  await client.end();
})();
