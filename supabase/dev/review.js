// Review queue. Nothing generated reaches the app until a person approves it here.
//
// Candidate signals:
//   node supabase/dev/review.js list
//   node supabase/dev/review.js approve <candidate id> <your name>
//   node supabase/dev/review.js reject <candidate id> <your name> <reason...>
//   node supabase/dev/review.js edit <candidate id> <your name> <new text...>
//
// Generated texts (the explanation on a signal, and the "how it closed" text). Until a text is approved the app shows the plain
// rule-based text. An id is written r:<candidate id> for an explanation and c:<signal id> for a close text.
//   node supabase/dev/review.js texts list                       every text waiting, next to the facts it was written from
//   node supabase/dev/review.js texts show <r:id|c:id>           one text in full, with the safety checks run again
//   node supabase/dev/review.js texts edit <r:id|c:id> <your name> <new text...>
//   node supabase/dev/review.js texts approve <r:id|c:id> <your name>
//   node supabase/dev/review.js texts approve-all <your name> [--dry]   approves every waiting text that passes the checks
//
// Needs SUPABASE_DB_PASSWORD (read from .env.local if not set) and the `pg` package.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');
const { Client } = require('pg');

function env(name) {
  if (process.env[name]) return process.env[name];
  const file = path.join(__dirname, '..', '..', '.env.local');
  if (!fs.existsSync(file)) return undefined;
  const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((l) => l.startsWith(`${name}=`));
  return line ? line.slice(name.length + 1).trim() : undefined;
}

// The same safety checks the Edge Function runs, loaded from the same source files.
function loadTs(file, dependencies = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    require: (name) => {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    Date, Set, Map, Math, Number, JSON, Object, Array, String, console,
  });
  return exports;
}
const closeChecks = loadTs('supabase/functions/run-pipeline/ai-close-checks.ts');
const { checkGeneratedText } = loadTs('supabase/functions/run-pipeline/ai-safety.ts', { './ai-close-checks.ts': closeChecks });

const KIND = { r: 'reason', c: 'close' };

function parseId(token) {
  const m = /^([rc]):([0-9a-f-]{36})$/i.exec(token || '');
  if (!m) throw new Error('Give the id as r:<candidate id> or c:<signal id>, as shown by "texts list".');
  return { kind: KIND[m[1].toLowerCase()], id: m[2] };
}

async function waiting(client) {
  const reasons = (
    await client.query(`
      select c.id, a.symbol, c.timeframe, c.direction, c.rationale, c.ai_text as text, c.ai_version as version, c.ai_facts as facts, c.ai_edited_by as edited_by,
             c.status, (select s.status from signals s where s.candidate_id = c.id limit 1) signal_status
      from signal_candidates c join assets a on a.id = c.asset_id
      where c.ai_status = 'done' and nullif(c.ai_text, '') is not null and c.ai_approved_at is null
        and (c.status in ('pending', 'accepted') or exists (select 1 from signals s where s.candidate_id = c.id))
      order by c.created_at`)
  ).rows.map((r) => ({ ...r, kind: 'reason', token: `r:${r.id}`, plain: r.rationale }));
  const closes = (
    await client.query(`
      select s.id, a.symbol, s.timeframe, s.direction, s.status as signal_status, s.highest_tp, s.result_r, s.close_text as text, s.close_text_version as version,
             s.close_text_facts as facts, s.closed_at
      from signals s join assets a on a.id = s.asset_id
      where s.close_text_status = 'pending_review' and not s.is_sample
      order by s.closed_at`)
  ).rows.map((r) => ({ ...r, kind: 'close', token: `c:${r.id}`, plain: null }));
  return [...reasons, ...closes];
}

function verdict(item) {
  if (!item.facts) return { checked: false, ok: false, reason: 'no facts were stored with this text, so it cannot be checked' };
  const result = checkGeneratedText(item.text, item.facts, item.kind === 'close' ? 'close' : 'candidate');
  return { checked: true, ok: result.ok, reason: result.ok ? null : result.reason };
}

function describe(item, full) {
  const v = verdict(item);
  const head = `${item.token}\n  ${item.symbol} ${item.timeframe} ${String(item.direction).toUpperCase()}  ${item.kind === 'close' ? `closed: ${item.signal_status}` : `explanation${item.signal_status ? ` (signal ${item.signal_status})` : ' (not published yet)'}`}`;
  const status = v.checked ? (v.ok ? 'checks: passed' : `checks: FAILED, ${v.reason}`) : `checks: not run, ${v.reason}`;
  const lines = [head, `  Text${item.edited_by ? ` (edited by ${item.edited_by})` : ''}: ${item.text}`, `  ${status}`];
  if (item.plain) lines.push(`  Plain text shown until approved: ${item.plain}`);
  if (full || item.facts) lines.push(`  Facts: ${item.facts ? JSON.stringify(item.facts) : '(none stored)'}`);
  return lines.join('\n') + '\n';
}

(async () => {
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
      const args = rest; // after: texts <sub> <id or name>
      if (sub === 'list') {
        const items = await waiting(client);
        if (items.length === 0) console.log('No generated text is waiting for approval.');
        items.forEach((item) => console.log(describe(item, false)));
        const passed = items.filter((i) => verdict(i).ok).length;
        console.log(`${items.length} waiting, ${passed} pass the checks.`);
      } else if (sub === 'show') {
        const target = parseId(who);
        const item = (await waiting(client)).find((i) => i.id === target.id && i.kind === target.kind);
        console.log(item ? describe(item, true) : 'That text is not waiting for approval.');
      } else if (sub === 'edit' && who && args[0] && args.length > 1) {
        const target = parseId(who);
        await client.query('select edit_ai_text($1, $2, $3, $4)', [target.kind, target.id, args[0], args.slice(1).join(' ')]);
        console.log('Saved. It is waiting for approval again; the app still shows the plain text.');
      } else if (sub === 'approve' && who && args[0]) {
        const target = parseId(who);
        await client.query('select approve_ai_text($1, $2, $3)', [target.kind, target.id, args[0]]);
        console.log(target.kind === 'reason' ? 'Approved. A published signal now shows this explanation.' : 'Approved. The close text is now shown on that signal.');
      } else if (sub === 'approve-all' && who) {
        const items = await waiting(client);
        const ok = items.filter((i) => verdict(i).ok);
        const dry = process.argv.includes('--dry');
        for (const item of ok) {
          if (!dry) await client.query('select approve_ai_text($1, $2, $3)', [item.kind, item.id, who]);
          console.log(`${dry ? 'would approve' : 'approved'} ${item.token} ${item.symbol}`);
        }
        console.log(`${dry ? 'Would approve' : 'Approved'} ${ok.length} of ${items.length}. ${items.length - ok.length} left for you to read, edit or leave.`);
      } else {
        console.log('Usage: texts list | texts show <id> | texts edit <id> <name> <text> | texts approve <id> <name> | texts approve-all <name> [--dry]');
        process.exitCode = 1;
      }
    } else if (command === 'list') {
      const { rows } = await client.query(
        'select q.*, c.ai_text, c.ai_status, c.ai_version, c.ai_edited_by from review_queue q join signal_candidates c on c.id = q.id',
      );
      if (rows.length === 0) console.log('Nothing is waiting for review.');
      rows.forEach((r) =>
        console.log(`${r.id}\n  ${r.symbol} ${r.timeframe} ${r.direction.toUpperCase()} (${r.rule})  entry ${r.entry_price}  SL ${r.stop_loss}  TP ${r.tp1} / ${r.tp2} / ${r.tp3}  R:R at TP2 ${r.reward_to_risk_tp2}\n  Text (${r.ai_status}${r.ai_version ? `, prompt v${r.ai_version}` : ''}${r.ai_edited_by ? `, edited by ${r.ai_edited_by}` : ''}):\n  ${r.ai_text || r.rationale}\n`),
      );
    } else if (command === 'approve' && sub && who) {
      await client.query('select approve_candidate($1, $2)', [sub, who]);
      console.log('Approved. The publisher turns it into an active signal within a minute.');
    } else if (command === 'edit' && sub && who && rest.length) {
      await client.query('select edit_ai_text($1, $2, $3, $4)', ['reason', sub, who, rest.join(' ')]);
      console.log('Text saved. It is waiting for approval: node supabase/dev/review.js texts approve r:' + sub + ' <name>');
    } else if (command === 'reject' && sub && who && rest.length) {
      await client.query('select reject_candidate($1, $2, $3)', [sub, who, rest.join(' ')]);
      console.log('Rejected.');
    } else {
      console.log('Usage: list | approve <id> <name> | reject <id> <name> <reason> | edit <id> <name> <text> | texts ...  (see the top of this file)');
      process.exitCode = 1;
    }
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
  await client.end();
})();
