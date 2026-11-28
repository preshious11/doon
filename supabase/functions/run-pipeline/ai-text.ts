// Written text for signals. The prompts and the rule notes are read from the database (versioned, editable there), never from this file.
//   * generateExplanations: the "why this signal" note. The facts are measured by the database from the candles the rule used; the AI
//     only turns them into words. A text is stored only if it passes every check. A signal is never held back for its text: it is
//     published with its facts, and this keeps trying on a schedule (5, 15, 30, 60 minutes, then hourly, for 24 hours).
//   * generateCloseTexts: the "how it closed" note, written after the close, with the same checks and schedule.
// The Gemini key is an Edge Function secret. It is never sent to the app.
import { checkGeneratedText } from './ai-safety.ts';
import { buildCloseFacts } from './ai-facts.ts';
import { budgetFor, newestFirst, nextRetryAt, shouldGiveUp, CLOSE_PER_RUN } from './ai-schedule.ts';

// deno-lint-ignore no-explicit-any
type Db = any;

const MODELS = [Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-3.1-flash-lite'];

async function timedFetch(url: string, init: RequestInit, ms: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

type Answer = { text: string | null; transient: boolean; rateLimited: boolean; problem?: string };

async function ask(system: string, userText: string, key: string): Promise<Answer> {
  let transient = false;
  let rateLimited = false;
  let problem = '';
  for (const model of MODELS) {
    try {
      const res = await timedFetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: userText }] }],
            generationConfig: { temperature: 0.6, maxOutputTokens: 500, thinkingConfig: { thinkingBudget: 0 } },
          }),
        },
        8000,
      );
      if (!res.ok) {
        transient = res.status === 429 || res.status >= 500;
        rateLimited = rateLimited || res.status === 429;
        problem = `${model} HTTP ${res.status}`;
        continue;
      }
      const body = await res.json();
      const parts = body?.candidates?.[0]?.content?.parts;
      const text = Array.isArray(parts) ? parts.map((p: { text?: string }) => p?.text ?? '').join('').trim() : '';
      if (text) return { text, transient: false, rateLimited: false };
      problem = `${model} empty reply`;
    } catch (e) {
      transient = true;
      problem = `${model} ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  return { text: null, transient, rateLimited, problem };
}

async function activePrompt(db: Db, key: string): Promise<{ version: number; text: string } | null> {
  const { data, error } = await db.rpc('active_ai_prompt', { p_key: key });
  if (error || !Array.isArray(data) || data.length === 0) return null;
  return { version: data[0].version, text: data[0].text };
}

type Failure = { at: string; reason: string };
const keepLast = (failures: Failure[], add: Failure): Failure[] => [...failures, add].slice(-5);

// ---------------------------------------------------------------------------------------------------------------------------------
// "Why this signal"
// ---------------------------------------------------------------------------------------------------------------------------------

type Candidate = {
  id: string;
  rule: string | null;
  ai_facts: Record<string, unknown> | null;
  ai_failures: Failure[] | null;
  ai_attempts: number;
  ai_until: string | null;
  created_at: string;
};

async function attemptExplanation(db: Db, key: string, prompt: { version: number; text: string }, row: Candidate, anchor: Date, stats: Stats): Promise<void> {
  const now = new Date();
  let facts = row.ai_facts;
  if (!facts) {
    await db.rpc('refresh_candidate_facts', { p_id: row.id });
    const { data } = await db.from('signal_candidates').select('ai_facts').eq('id', row.id).single();
    facts = data?.ai_facts ?? null;
  }
  const attempts = (row.ai_attempts ?? 0) + 1;
  const failures = row.ai_failures ?? [];
  const fail = async (reason: string) => {
    const gaveUp = shouldGiveUp(anchor, now);
    await db
      .from('signal_candidates')
      .update({
        ai_status: gaveUp ? 'gave_up' : 'pending',
        ai_attempts: attempts,
        ai_failures: keepLast(failures, { at: now.toISOString(), reason }),
        ai_next_at: gaveUp ? null : nextRetryAt(anchor, attempts, now).toISOString(),
      })
      .eq('id', row.id);
    stats.failed += 1;
    stats.reasons.push(reason);
    if (gaveUp) stats.gave_up += 1;
  };
  if (!facts) return fail('no facts could be measured for this signal');

  const { data: note } = await db.rpc('active_rule_explainer', { p_rule: row.rule ?? '' });
  const user = `Facts:\n${JSON.stringify({ ...facts, mentionable: undefined })}\n\nRule note:\n${JSON.stringify(note ?? {})}\n${
    failures.length ? `\nprevious_failures: ${JSON.stringify(failures.map((f) => f.reason))}\n` : ''
  }\nWrite the note. Plain text only.`;
  const answer = await ask(prompt.text, user, key);
  if (answer.rateLimited) stats.rate_limited = true;
  if (!answer.text) return fail(`AI unavailable: ${answer.problem ?? 'no reply'}`);
  const checked = checkGeneratedText(answer.text, facts, 'explanation');
  if (!checked.ok) return fail(checked.reason);
  await db
    .from('signal_candidates')
    .update({ ai_text: checked.text, ai_status: 'done', ai_version: prompt.version, ai_attempts: attempts, ai_failures: [], ai_next_at: null })
    .eq('id', row.id);
  stats.ready += 1;
}

type Stats = { tried: number; ready: number; failed: number; gave_up: number; rate_limited: boolean; reasons: string[]; note?: string };
const newStats = (): Stats => ({ tried: 0, ready: 0, failed: 0, gave_up: 0, rate_limited: false, reasons: [] });

export async function generateExplanations(db: Db, key: string) {
  const stats = { fresh: newStats(), retry: newStats() };
  // Close out anything whose time is up or whose signal has closed. These keep showing their facts.
  await db.rpc('close_out_explanations');
  if (!key) return { ...stats, note: 'no Gemini key; signals show their facts' };
  const prompt = await activePrompt(db, 'signal_text');
  if (!prompt) return { ...stats, note: 'no active prompt; signals show their facts' };
  const now = new Date();

  // New signals first.
  const { data: fresh, error: freshError } = await db
    .from('signal_candidates')
    .select('id, rule, ai_facts, ai_failures, ai_attempts, ai_until, created_at')
    .eq('ai_status', 'pending')
    .eq('ai_attempts', 0)
    .not('rule', 'is', null)
    .gte('created_at', new Date(now.getTime() - 3 * 3_600_000).toISOString())
    .order('created_at', { ascending: false })
    .limit(10);
  if (freshError) throw new Error(`new candidates query: ${freshError.message}`);
  // Retries that are due, for signals still open, newest first. Two plain queries: candidates and signals are joined here, because the
  // two tables have more than one foreign key between them and the API cannot choose one.
  const { data: dueCandidates, error: dueError } = await db
    .from('signal_candidates')
    .select('id, rule, ai_facts, ai_failures, ai_attempts, ai_until, created_at')
    .eq('ai_status', 'pending')
    .lte('ai_next_at', now.toISOString())
    .order('ai_next_at', { ascending: true })
    .limit(60);
  if (dueError) throw new Error(`retry query: ${dueError.message}`);
  const dueIds = (dueCandidates ?? []).map((r: { id: string }) => r.id);
  const { data: openSignals, error: openError } = dueIds.length
    ? await db.from('signals').select('candidate_id, published_at').in('candidate_id', dueIds).in('status', ['active', 'tp1_hit', 'tp2_hit'])
    : { data: [], error: null };
  if (openError) throw new Error(`open signals query: ${openError.message}`);
  const publishedAt = new Map<string, string>((openSignals ?? []).map((r: { candidate_id: string; published_at: string }) => [r.candidate_id, r.published_at]));
  const due = (dueCandidates ?? []).filter((r: { id: string }) => publishedAt.has(r.id)).map((r: Candidate) => ({ ...r, published_at: publishedAt.get(r.id) }));
  // A candidate is tried once per run, as new or as a retry, never both.
  const freshIds = new Set((fresh ?? []).map((r: { id: string }) => r.id));
  const dueRows = due.filter((r: { id: string }) => !freshIds.has(r.id));
  const budget = budgetFor((fresh ?? []).length, dueRows.length);

  for (const row of newestFirst((fresh ?? []) as (Candidate & { published_at?: string })[]).slice(0, budget.fresh)) {
    if (stats.fresh.rate_limited) break;
    stats.fresh.tried += 1;
    await attemptExplanation(db, key, prompt, row, new Date(row.created_at), stats.fresh);
  }
  const retries = dueRows as (Candidate & { published_at: string })[];
  for (const row of newestFirst(retries).slice(0, budget.retry)) {
    if (stats.fresh.rate_limited || stats.retry.rate_limited) break;
    stats.retry.tried += 1;
    await attemptExplanation(db, key, prompt, row, new Date(row.published_at ?? row.created_at), stats.retry);
  }
  return stats;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// "How it closed"
// ---------------------------------------------------------------------------------------------------------------------------------

export async function generateCloseTexts(db: Db, key: string) {
  const stats = newStats();
  if (!key) return { ...stats, note: 'no Gemini key' };
  const prompt = await activePrompt(db, 'close_text');
  if (!prompt) return { ...stats, note: 'no active close prompt' };
  const now = new Date();
  const { data: rows, error } = await db
    .from('signals')
    .select('id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, highest_tp, result_r, published_at, closed_at, close_text_attempts, close_text_failures, close_text_until, assets!inner (symbol, name, price_decimals)')
    .in('status', ['tp3_hit', 'stopped', 'expired'])
    .in('close_text_status', ['none', 'pending'])
    .not('entry_reached_at', 'is', null)
    .eq('is_sample', false)
    .or(`close_text_next_at.is.null,close_text_next_at.lte.${now.toISOString()}`)
    .gt('close_text_until', now.toISOString())
    .order('closed_at', { ascending: false })
    .limit(CLOSE_PER_RUN);
  if (error) throw new Error(error.message);
  // How the last few texts began, so a new one does not start the same way.
  const { data: recent } = await db.from('signals').select('close_text').eq('close_text_status', 'ready').not('close_text', 'is', null).order('closed_at', { ascending: false }).limit(4);
  const recentTexts: string[] = (recent ?? []).map((r: { close_text: string }) => r.close_text);
  for (const row of rows ?? []) {
    if (stats.rate_limited) break;
    stats.tried += 1;
    const asset = row.assets as { symbol: string; name: string; price_decimals: number };
    const { data: events } = await db.from('signal_events').select('kind, price, occurred_at').eq('signal_id', row.id).order('occurred_at');
    const facts = buildCloseFacts(row, events ?? [], asset);
    const attempts = (row.close_text_attempts ?? 0) + 1;
    const failures: Failure[] = row.close_text_failures ?? [];
    const anchor = new Date(row.closed_at ?? row.published_at);
    const fail = async (reason: string) => {
      const gaveUp = shouldGiveUp(anchor, new Date());
      await db
        .from('signals')
        .update({
          close_text_status: gaveUp ? 'gave_up' : 'pending',
          close_text_attempts: attempts,
          close_text_failures: keepLast(failures, { at: new Date().toISOString(), reason }),
          close_text_next_at: gaveUp ? null : nextRetryAt(anchor, attempts, new Date()).toISOString(),
          close_text_facts: facts,
        })
        .eq('id', row.id);
      stats.failed += 1;
      stats.reasons.push(reason);
      if (gaveUp) stats.gave_up += 1;
    };
    const avoid = recentTexts.map((t) => t.split(/\s+/).slice(0, 2).join(' '));
    const user = `Facts (this signal has closed):\n${JSON.stringify(facts)}\n\navoid_openings: ${JSON.stringify(avoid)}\n${
      failures.length ? `previous_failures: ${JSON.stringify(failures.map((f) => f.reason))}\n` : ''
    }\nWrite the note. Plain text only.`;
    const answer = await ask(prompt.text, user, key);
    if (answer.rateLimited) stats.rate_limited = true;
    if (!answer.text) {
      await fail(`AI unavailable: ${answer.problem ?? 'no reply'}`);
      continue;
    }
    const checked = checkGeneratedText(answer.text, facts, 'close', { recentTexts });
    if (!checked.ok) {
      await fail(checked.reason);
      continue;
    }
    await db
      .from('signals')
      .update({ close_text: checked.text, close_text_status: 'ready', close_text_version: prompt.version, close_text_attempts: attempts, close_text_failures: [], close_text_next_at: null, close_text_facts: facts })
      .eq('id', row.id);
    recentTexts.unshift(checked.text);
    stats.ready += 1;
  }
  return stats;
}
