// Review tool. Signals are published at once and never wait for a written explanation; this is for looking at the texts and fixing them.
//
// Candidate signals:
//   node supabase/dev/review.js list
//   node supabase/dev/review.js approve <candidate id> <your name>
//   node supabase/dev/review.js reject <candidate id> <your name> <reason...>
//
// Written texts: the "why this signal" explanation and the "how it closed" text. An id is written r:<candidate id> for an explanation
// and c:<signal id> for a close text, exactly as "texts list" prints them.
//   node supabase/dev/review.js texts list                        the texts that are ready, newest first (add --all for more)
//   node supabase/dev/review.js texts attention                   published signals still waiting for a text, or that gave up, with why
//   node supabase/dev/review.js texts show <r:id|c:id>            one text with its facts, its state and the reasons earlier tries failed
//   node supabase/dev/review.js texts edit <r:id|c:id> <your name> <new text...>    shown in the app at once; records who and when
//   node supabase/dev/review.js texts regenerate <r:id|c:id>      starts again for 24 hours (the next pipeline run tries it)
//
// Needs SUPABASE_DB_PASSWORD (read from .env.local if not set) and the `pg` package.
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

const KIND = { r: 'reason', c: 'close' };

function parseId(token) {
  const m = /^([rc]):([0-9a-f-]{36})$/i.exec(token || '');
  if (!m) throw new Error('Give the id as r:<candidate id> or c:<signal id>, as shown by "texts list".');
  return { kind: KIND[m[1].toLowerCase()], id: m[2] };
}

const reasonsOf = (failures) => (Array.isArray(failures) && failures.length ? failures.map((f) => `${String(f.at).slice(0, 16)} ${f.reason}`).join('\n      ') : 'none recorded');

async function explanationRows(client, where) {
  return (
    await client.query(`
      select c.id, a.symbol, c.timeframe, c.direction, c.rule, c.ai_status as state, c.ai_text as text, c.ai_version as version, c.ai_attempts as attempts,
             c.ai_failures as failures, c.ai_next_at as next_at, c.ai_until as until, c.ai_edited_by as edited_by, c.ai_facts as facts,
             s.status as signal_status, s.published_at
      from signal_candidates c join signals s on s.candidate_id = c.id join assets a on a.id = c.asset_id
      where ${where} order by s.published_at desc limit 200`)
  ).rows.map((r) => ({ ...r, kind: 'reason', token: `r:${r.id}` }));
}

async function closeRows(client, where) {
  return (
    await client.query(`
      select s.id, a.symbol, s.timeframe, s.direction, s.close_text_status as state, s.close_text as text, s.close_text_version as version,
             s.close_text_attempts as attempts, s.close_text_failures as failures, s.close_text_next_at as next_at, s.close_text_until as until,
             s.close_text_edited_by as edited_by, s.close_text_facts as facts, s.status as signal_status, s.closed_at as published_at
      from signals s join assets a on a.id = s.asset_id
      where s.closed_at is not null and not s.is_sample and ${where} order by s.closed_at desc limit 200`)
  ).rows.map((r) => ({ ...r, kind: 'close', token: `c:${r.id}` }));
}

function describe(item, full) {
  const head = `${item.token}\n  ${item.symbol} ${item.timeframe} ${String(item.direction).toUpperCase()}  ${item.kind === 'close' ? `closed (${item.signal_status})` : `explanation, signal ${item.signal_status}`}  state: ${item.state}, tries: ${item.attempts}${item.edited_by ? `, edited by ${item.edited_by}` : ''}`;
  const lines = [head];
  if (item.text) lines.push(`  Text: ${item.text}`);
  if (item.state !== 'ready') lines.push(`  Failure reasons:\n      ${reasonsOf(item.failures)}`);
  if (item.state === 'pending' && item.next_at) lines.push(`  Next try: ${new Date(item.next_at).toISOString().slice(0, 16)}`);
  if (item.until) lines.push(`  Tries until: ${new Date(item.until).toISOString().slice(0, 16)}`);
  if (full) lines.push(`  Facts: ${item.facts ? JSON.stringify(item.facts) : '(none stored)'}`);
  return lines.join('\n') + '\n';
}

(async () => {
  await check({ operation: 'review', expectedMb: 1 });
  const [command, sub, who, ...rest] = process.argv.slice(2);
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
    if (command === 'texts') {
      if (sub === 'list') {
        const all = process.argv.includes('--all');
        const items = [...(await explanationRows(client, "c.ai_status = 'done'")), ...(await closeRows(client, "s.close_text_status = 'ready'"))].slice(0, all ? 400 : 40);
        if (items.length === 0) console.log('No written text is ready yet.');
        items.forEach((item) => console.log(describe(item, false)));
        console.log(`${items.length} ready text(s) shown.`);
      } else if (sub === 'attention') {
        const waiting = await explanationRows(client, "c.ai_status in ('pending', 'gave_up', 'failed') and s.status in ('active', 'tp1_hit', 'tp2_hit', 'tp3_hit', 'stopped', 'expired') and s.published_at > now() - interval '3 days'");
        const closes = await closeRows(client, "s.close_text_status in ('pending', 'gave_up') and s.closed_at > now() - interval '3 days'");
        const items = [...waiting, ...closes];
        if (items.length === 0) console.log('Every recent published signal has its text.');
        items.forEach((item) => console.log(describe(item, false)));
        const gaveUp = items.filter((i) => i.state === 'gave_up').length;
        console.log(`${items.length} signal text(s) need a look: ${items.length - gaveUp} still being tried, ${gaveUp} gave up (they show their facts or the plain result line).`);
      } else if (sub === 'show' && who) {
        const target = parseId(who);
        const items = target.kind === 'reason' ? await explanationRows(client, `c.id = '${target.id}'`) : await closeRows(client, `s.id = '${target.id}'`);
        console.log(items.length ? describe(items[0], true) : 'No such text.');
      } else if (sub === 'edit' && who && rest[0] && rest.length > 1) {
        const target = parseId(who);
        await client.query('select edit_explanation($1, $2, $3, $4)', [target.kind, target.id, rest[0], rest.slice(1).join(' ')]);
        console.log('Saved. The app shows it now; it records who edited it and when.');
      } else if (sub === 'regenerate' && who) {
        const target = parseId(who);
        await client.query('select regenerate_explanation($1, $2)', [target.kind, target.id]);
        console.log('Started again. The next pipeline run (within 5 minutes) writes it.');
      } else {
        console.log('Usage: texts list | texts attention | texts show <id> | texts edit <id> <name> <text> | texts regenerate <id>');
        process.exitCode = 1;
      }
    } else if (command === 'list') {
      const { rows } = await client.query('select q.*, c.ai_text, c.ai_status, c.ai_version, c.ai_edited_by from review_queue q join signal_candidates c on c.id = q.id');
      if (rows.length === 0) console.log('Nothing is waiting for review.');
      rows.forEach((r) =>
        console.log(`${r.id}\n  ${r.symbol} ${r.timeframe} ${r.direction.toUpperCase()} (${r.rule})  entry ${r.entry_price}  SL ${r.stop_loss}  TP ${r.tp1} / ${r.tp2} / ${r.tp3}  R:R at TP2 ${r.reward_to_risk_tp2}\n`),
      );
    } else if (command === 'approve' && sub && who) {
      await client.query('select approve_candidate($1, $2)', [sub, who]);
      console.log('Approved. The publisher turns it into an active signal within a minute.');
    } else if (command === 'reject' && sub && who && rest.length) {
      await client.query('select reject_candidate($1, $2, $3)', [sub, who, rest.join(' ')]);
      console.log('Rejected.');
    } else {
      console.log('Usage: list | approve <id> <name> | reject <id> <name> <reason> | texts ...  (see the top of this file)');
      process.exitCode = 1;
    }
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
  record('review', 1024 * 1024); // ~1 MB: reads signals, candidates, texts
  await client.end();
})();
