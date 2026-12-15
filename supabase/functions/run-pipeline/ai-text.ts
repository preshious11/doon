// Written text for signals. The prompts and the rule notes are read from the database (versioned, editable there), never from this file.
//   * generateExplanations: the "why this signal" note. The facts are measured by the database from the candles the rule used; the AI
//     only turns them into words. A text is stored only if it passes every check. A signal is never held back for its text: it is
//     published with its facts, and this keeps trying on a schedule (5, 15, 30, 60 minutes, then hourly, for 24 hours).
//   * generateCloseTexts: the "how it closed" note, written after the close, with the same checks and schedule.
// The Gemini key is an Edge Function secret. It is never sent to the app.
import { checkGeneratedText } from './ai-safety.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import type { Database, Json } from '../../../src/lib/database.generated.ts';
import { buildCloseFacts, withDerivedFacts } from './ai-facts.ts';
import { budgetFor, newestFirst, nextRetryAt, shouldGiveUp, CLOSE_PER_RUN, CLOSE_TEXT_HOURS, PROVIDER_PREFIX, isProviderProblem, providerBackoffMinutes, trailingProviderProblems } from './ai-schedule.ts';

type Db = SupabaseClient<Database>;

// One call to the provider may take at most this long. Together with the pipeline's own 60 second wait this keeps a run well inside its limit.
const CALL_LIMIT_MS = 5000;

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

// Every request sent to the provider is counted, so the real number per day can be read from ai_requests (view ai_requests_per_day).
type RequestLogRow = { model: string; kind: string; status: number | null; ok: boolean; ms: number; rate_limited: boolean };
export type RequestLog = RequestLogRow[];
export async function flushRequestLog(db: Db, requestLog: RequestLog): Promise<void> {
  if (requestLog.length === 0) return;
  const rows = requestLog.splice(0, requestLog.length);
  const { error } = await db.from('ai_requests').insert(rows);
  if (error) throw new Error('ai_log_write_failed');
}

type ProviderProblem = 'unavailable' | 'rate_limited';
type Answer = { text: string | null; transient: boolean; rateLimited: boolean; problem?: ProviderProblem };

// Only the quota class affects the existing per-model backoff.
async function isDailyQuota(response: Response): Promise<boolean> {
  try {
    const body = await response.json();
    return Array.isArray(body?.error?.details) && body.error.details.some(
      (detail: { violations?: { quotaId?: string }[] }) => Array.isArray(detail?.violations) &&
        detail.violations.some(violation => /PerDay/i.test(violation?.quotaId ?? '')),
    );
  } catch {
    return false;
  }
}

// A model whose daily limit is used up is skipped until the next UTC midnight (the free tier allows only a few requests a day per model).
const exhaustedUntil = new Map<string, number>();
const nextUtcMidnight = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1); };

async function ask(system: string, userText: string, key: string, kind: string, requestLog: RequestLog): Promise<Answer> {
  let transient = false;
  let rateLimited = false;
  let problem: ProviderProblem = 'unavailable';
  for (const model of MODELS) {
    if ((exhaustedUntil.get(model) ?? 0) > Date.now()) { problem = 'rate_limited'; rateLimited = true; transient = true; continue; }
    const diagnosticModel = ['gemini-3.8-flash', 'gemini-flash-latest', 'gemini-3.1-flash-lite'].includes(model) ? model : 'configured';
    const startedAt = Date.now();
    const logIndex = requestLog.length;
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
        CALL_LIMIT_MS,
      );
      requestLog.push({ model: diagnosticModel, kind, status: res.status, ok: res.ok, ms: Date.now() - startedAt, rate_limited: res.status === 429 });
      if (!res.ok) {
        transient = res.status === 429 || res.status >= 500;
        rateLimited = rateLimited || res.status === 429;
        problem = res.status === 429 ? 'rate_limited' : 'unavailable';
        // A per-day limit is per model: remember it and try the next model. A per-minute limit or an outage is the same for every model: stop here.
        if (res.status === 429 && await isDailyQuota(res)) { exhaustedUntil.set(model, nextUtcMidnight()); continue; }
        if (transient) break;
        continue;
      }
      const body = await res.json();
      const parts = body?.candidates?.[0]?.content?.parts;
      const text = Array.isArray(parts) ? parts.map((p: { text?: string }) => p?.text ?? '').join('').trim() : '';
      if (text) return { text, transient: false, rateLimited: false };
      problem = 'unavailable';
    } catch {
      if (requestLog.length === logIndex) requestLog.push({ model: diagnosticModel, kind, status: null, ok: false, ms: Date.now() - startedAt, rate_limited: false });
      transient = true;
      problem = 'unavailable';
    }
  }
  return { text: null, transient, rateLimited, problem };
}

async function activePrompt(db: Db, key: string): Promise<{ version: number; text: string } | null> {
  const { data, error } = await db.rpc('active_ai_prompt', { p_key: key });
  if (error) throw new Error('ai_prompt_read_failed');
  if (!Array.isArray(data) || data.length === 0) return null;
  return { version: data[0].version, text: data[0].text };
}

type Failure = { at?: string; reason: string };
const factsObject = (value: Json | undefined) => value && typeof value === 'object' && !Array.isArray(value) ? value : null;
function failureHistory(value: Json): Failure[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => {
    const entry = factsObject(item);
    return typeof entry?.reason === 'string' ? [{ reason: entry.reason }] : [];
  });
}
const keepLast = (failures: Failure[], add: Failure): Failure[] => [...failures, add].slice(-5);
const checkFailures = (failures: Failure[]): Failure[] => failures.filter((f) => !isProviderProblem(f.reason));

/** The ways to open an explanation, one picked from the candidate's id so neighbouring signals do not read alike. */
const OPENING_STYLES = [
  'Open with what the price did on this chart, in plain words.',
  'Open with the asset and the timeframe, then what happened on the chart.',
  'Open with how far away the stop is, as a percent of the entry, then why it is there.',
  'Open with the risk to reward (what the targets pay compared with the stop), then what the chart did.',
  'Open with what the average or the range did, described as a movement, then say which side it is on.',
];
export const openingStyleFor = (id: string): string => OPENING_STYLES[[...id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % OPENING_STYLES.length];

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
function decodeCandidate(row: Omit<Candidate, 'ai_facts' | 'ai_failures'> & { ai_facts: Json; ai_failures: Json }): Candidate {
  return { ...row, ai_facts: factsObject(row.ai_facts), ai_failures: failureHistory(row.ai_failures) };
}

async function attemptExplanation(db: Db, key: string, prompt: { version: number; text: string }, row: Candidate, anchor: Date, stats: Stats, requestLog: RequestLog): Promise<void> {
  const now = new Date();
  let facts = row.ai_facts;
  if (!facts) {
    await db.rpc('refresh_candidate_facts', { p_id: row.id }).throwOnError();
    const { data } = await db.from('signal_candidates').select('ai_facts').eq('id', row.id).single().throwOnError();
    facts = factsObject(data?.ai_facts);
  }
  const failures = row.ai_failures ?? [];
  const attempts = (row.ai_attempts ?? 0) + 1;
  // Only a text that failed a check counts as a failed attempt, and only that can end in "gave up".
  const fail = async () => {
    const gaveUp = row.ai_until ? now.getTime() >= Date.parse(row.ai_until) : shouldGiveUp(anchor, now);
    await db
      .from('signal_candidates')
      .update({
        ai_status: gaveUp ? 'gave_up' : 'pending',
        ai_attempts: attempts,
        ai_failures: keepLast(failures, { at: now.toISOString(), reason: 'validation_failed' }),
        ai_next_at: gaveUp ? null : nextRetryAt(anchor, attempts, now).toISOString(),
      })
      .eq('id', row.id).select('id').single().throwOnError();
    stats.failed += 1;
    stats.reasons.push('validation_failed');
    if (gaveUp) stats.gave_up += 1;
  };
  // A rate limit, an outage or a timeout says nothing about the text. Wait longer each time, do not count an attempt, and move the
  // 24-hour limit by the same wait so the time spent waiting never causes "gave up".
  const wait = async (problem: ProviderProblem = 'unavailable') => {
    const waitMinutes = providerBackoffMinutes(trailingProviderProblems(failures.map((f) => f.reason)));
    const next = new Date(now.getTime() + waitMinutes * 60_000);
    await db
      .from('signal_candidates')
      .update({
        ai_failures: keepLast(failures, { at: now.toISOString(), reason: `${PROVIDER_PREFIX}${problem}` }),
        ai_next_at: next.toISOString(),
        ...(row.ai_until ? { ai_until: new Date(Date.parse(row.ai_until) + waitMinutes * 60_000).toISOString() } : {}),
      })
      .eq('id', row.id).select('id').single().throwOnError();
    stats.waiting += 1;
    if (problem === 'rate_limited') stats.limited += 1;
    stats.reasons.push(`${PROVIDER_PREFIX}${problem}`);
  };
  if (!facts) return fail();

  const checkFacts = withDerivedFacts(facts);
  const { data: note } = await db.rpc('active_rule_explainer', { p_rule: row.rule ?? '' }).throwOnError();
  // How the other texts for this rule began, so this one does not begin the same way.
  const { data: recent } = await db
    .from('signal_candidates')
    .select('ai_text')
    .eq('rule', row.rule ?? '')
    .eq('ai_status', 'done')
    .not('ai_text', 'is', null)
    .neq('id', row.id)
    .order('created_at', { ascending: false })
    .limit(6).throwOnError();
  const recentTexts: string[] = (recent ?? []).map((r: { ai_text: string }) => r.ai_text);
  const avoid = recentTexts.map((t) => t.split(/\s+/).slice(0, 4).join(' '));
  const previous = checkFailures(failures).map((f) => f.reason);
  const user = `Facts:\n${JSON.stringify({ ...checkFacts, mentionable: undefined })}\n\nRule note:\n${JSON.stringify(note ?? {})}\n\nopening_style: ${openingStyleFor(row.id)}\navoid_openings: ${JSON.stringify(avoid)}\n${
    previous.length ? `previous_failures: ${JSON.stringify(previous)}\n` : ''
  }\nWrite the note. Plain text only.`;
  const answer = await ask(prompt.text, user, key, 'explanation', requestLog);
  if (answer.rateLimited) stats.rate_limited = true;
  if (!answer.text) return wait(answer.problem);
  const checked = checkGeneratedText(answer.text, checkFacts, 'explanation', { recentTexts });
  if (!checked.ok) return fail();
  await db
    .from('signal_candidates')
    .update({ ai_text: checked.text, ai_status: 'done', ai_version: prompt.version, ai_attempts: attempts, ai_failures: [], ai_next_at: null })
    .eq('id', row.id).select('id').single().throwOnError();
  stats.ready += 1;
}

type Stats = { tried: number; ready: number; failed: number; waiting: number; limited: number; gave_up: number; rate_limited: boolean; reasons: string[]; note?: string };
const newStats = (): Stats => ({ tried: 0, ready: 0, failed: 0, waiting: 0, limited: 0, gave_up: 0, rate_limited: false, reasons: [] });

export async function generateExplanations(db: Db, key: string, requestLog: RequestLog = []) {
  const stats = { fresh: newStats(), retry: newStats() };
  // Close out anything whose time is up or whose signal has closed. These keep showing their facts.
  await db.rpc('close_out_explanations').throwOnError();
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
    .or(`ai_next_at.is.null,ai_next_at.lte.${now.toISOString()}`)
    .not('rule', 'is', null)
    // Only candidates that became signals get a text: a candidate that was turned down never needs one, and each one used to cost a request.
    .not('published_signal_id', 'is', null)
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
  const publishedAt = new Map<string, string>();
  for (const row of openSignals ?? []) if (row.candidate_id) publishedAt.set(row.candidate_id, row.published_at);
  const due = (dueCandidates ?? []).filter(row => publishedAt.has(row.id))
    .map(row => ({ ...decodeCandidate(row), published_at: publishedAt.get(row.id) }));
  // A candidate is tried once per run, as new or as a retry, never both.
  const freshIds = new Set((fresh ?? []).map((r: { id: string }) => r.id));
  const dueRows = due.filter((r: { id: string }) => !freshIds.has(r.id));
  const budget = budgetFor((fresh ?? []).length, dueRows.length);

  for (const row of newestFirst((fresh ?? []).map(decodeCandidate)).slice(0, budget.fresh)) {
    if (stats.fresh.rate_limited) break;
    stats.fresh.tried += 1;
    try {
      await attemptExplanation(db, key, prompt, row, new Date(row.created_at), stats.fresh, requestLog);
    } catch {
      stats.fresh.failed += 1;
      stats.fresh.reasons.push('ai_operation_failed');
    }
  }
  const retries = dueRows as (Candidate & { published_at: string })[];
  for (const row of newestFirst(retries).slice(0, budget.retry)) {
    if (stats.fresh.rate_limited || stats.retry.rate_limited) break;
    stats.retry.tried += 1;
    try {
      await attemptExplanation(db, key, prompt, row, new Date(row.published_at ?? row.created_at), stats.retry, requestLog);
    } catch {
      stats.retry.failed += 1;
      stats.retry.reasons.push('ai_operation_failed');
    }
  }
  return stats;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// "How it closed"
// ---------------------------------------------------------------------------------------------------------------------------------

export async function generateCloseTexts(db: Db, key: string, requestLog: RequestLog = []) {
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
    // Only signals that closed in the last 48 hours get a written text. Older ones keep the plain result line.
    .gte('closed_at', new Date(now.getTime() - CLOSE_TEXT_HOURS * 3_600_000).toISOString())
    .order('closed_at', { ascending: false })
    .limit(CLOSE_PER_RUN);
  if (error) throw new Error(error.message);
  // How the last few texts began, so a new one does not start the same way.
  const { data: recent } = await db.from('signals').select('close_text').eq('close_text_status', 'ready').not('close_text', 'is', null).order('closed_at', { ascending: false }).limit(4).throwOnError();
  const recentTexts: string[] = (recent ?? []).map((r: { close_text: string }) => r.close_text);
  for (const row of rows ?? []) {
    if (stats.rate_limited) break;
    stats.tried += 1;
    const asset = row.assets as { symbol: string; name: string; price_decimals: number };
    const { data: events } = await db.from('signal_events').select('kind, price, occurred_at').eq('signal_id', row.id).order('occurred_at').throwOnError();
    const facts = buildCloseFacts(row, events ?? [], asset);
    const attempts = (row.close_text_attempts ?? 0) + 1;
    const failures = failureHistory(row.close_text_failures);
    const anchor = new Date(row.closed_at ?? row.published_at);
    const fail = async () => {
      const gaveUp = row.close_text_until ? Date.now() >= Date.parse(row.close_text_until) : shouldGiveUp(anchor, new Date());
      await db
        .from('signals')
        .update({
          close_text_status: gaveUp ? 'gave_up' : 'pending',
          close_text_attempts: attempts,
          close_text_failures: keepLast(failures, { at: new Date().toISOString(), reason: 'validation_failed' }),
          close_text_next_at: gaveUp ? null : nextRetryAt(anchor, attempts, new Date()).toISOString(),
          close_text_facts: facts,
        })
        .eq('id', row.id).select('id').single().throwOnError();
      stats.failed += 1;
      stats.reasons.push('validation_failed');
      if (gaveUp) stats.gave_up += 1;
    };
    // A rate limit or an outage is not a failed attempt: wait longer each time and move the 24-hour limit by the wait.
    const wait = async (problem: ProviderProblem = 'unavailable') => {
      const waitMinutes = providerBackoffMinutes(trailingProviderProblems(failures.map((f) => f.reason)));
      await db
        .from('signals')
        .update({
          close_text_failures: keepLast(failures, { at: new Date().toISOString(), reason: `${PROVIDER_PREFIX}${problem}` }),
          close_text_next_at: new Date(Date.now() + waitMinutes * 60_000).toISOString(),
          ...(row.close_text_until ? { close_text_until: new Date(Date.parse(row.close_text_until) + waitMinutes * 60_000).toISOString() } : {}),
        })
        .eq('id', row.id).select('id').single().throwOnError();
      stats.waiting += 1;
      if (problem === 'rate_limited') stats.limited += 1;
      stats.reasons.push(`${PROVIDER_PREFIX}${problem}`);
    };
    const avoid = recentTexts.map((t) => t.split(/\s+/).slice(0, 2).join(' '));
    const previous = checkFailures(failures).map((f) => f.reason);
    const user = `Facts (this signal has closed):\n${JSON.stringify(facts)}\n\navoid_openings: ${JSON.stringify(avoid)}\n${
      previous.length ? `previous_failures: ${JSON.stringify(previous)}\n` : ''
    }\nWrite the note. Plain text only.`;
    const answer = await ask(prompt.text, user, key, 'close', requestLog);
    if (answer.rateLimited) stats.rate_limited = true;
    if (!answer.text) {
      await wait(answer.problem);
      continue;
    }
    const checked = checkGeneratedText(answer.text, facts, 'close', { recentTexts });
    if (!checked.ok) {
      await fail();
      continue;
    }
    await db
      .from('signals')
      .update({ close_text: checked.text, close_text_status: 'ready', close_text_version: prompt.version, close_text_attempts: attempts, close_text_failures: [], close_text_next_at: null, close_text_facts: facts })
      .eq('id', row.id).select('id').single().throwOnError();
    recentTexts.unshift(checked.text);
    stats.ready += 1;
  }
  return stats;
}
