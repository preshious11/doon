// Generated text for signals. The prompt is read from the ai_prompts table (versioned, editable there), never from this file.
// Two jobs:
//   * generateCandidateTexts: writes the explanation when a candidate is created, so it can be reviewed and edited before it
//     is approved. A text that fails the safety checks is dropped and the plain rule text is used.
//   * generateCloseTexts: writes the "how it closed" text once, when a signal closes. It is never regenerated.
// The Gemini key is an Edge Function secret. It is never sent to the app.
import { checkGeneratedText } from './ai-safety.ts';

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

async function ask(system: string, userText: string, key: string): Promise<{ text: string | null; transient: boolean; problem?: string }> {
  let transient = false;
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
            generationConfig: { temperature: 0.7, maxOutputTokens: 400, thinkingConfig: { thinkingBudget: 0 } },
          }),
        },
        8000,
      );
      if (!res.ok) {
        transient = res.status === 429 || res.status >= 500;
        problem = `${model} HTTP ${res.status}`;
        continue;
      }
      const body = await res.json();
      const parts = body?.candidates?.[0]?.content?.parts;
      const text = Array.isArray(parts) ? parts.map((p: { text?: string }) => p?.text ?? '').join('').trim() : '';
      if (text) return { text, transient: false };
      problem = `${model} empty reply`;
    } catch (e) {
      transient = true;
      problem = `${model} ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  return { text: null, transient, problem };
}

async function activePrompt(db: Db): Promise<{ version: number; text: string } | null> {
  const { data, error } = await db.rpc('active_ai_prompt', { p_key: 'signal_text' });
  if (error || !Array.isArray(data) || data.length === 0) return null;
  return { version: data[0].version, text: data[0].text };
}

const TIMEFRAME_WORDS: Record<string, string> = { '15m': '15-minute', '1h': '1-hour', '4h': '4-hour', '1d': 'daily' };

export async function generateCandidateTexts(db: Db, key: string) {
  const stats = { written: 0, rejected: 0, retry: 0, skipped: 0, problems: [] as string[] };
  if (!key) {
    await db.from('signal_candidates').update({ ai_status: 'skipped' }).eq('ai_status', 'pending');
    return { ...stats, note: 'no Gemini key; plain rule text is used' };
  }
  const prompt = await activePrompt(db);
  if (!prompt) {
    await db.from('signal_candidates').update({ ai_status: 'skipped' }).eq('ai_status', 'pending');
    return { ...stats, note: 'no active prompt; plain rule text is used' };
  }
  const { data: rows, error } = await db
    .from('signal_candidates')
    .select('id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, rule, rationale, assets!inner (symbol, name, asset_class, price_decimals)')
    .eq('ai_status', 'pending')
    .order('created_at')
    .limit(3);
  if (error) throw new Error(error.message);
  for (const row of rows ?? []) {
    const asset = row.assets as { symbol: string; name: string; asset_class: string; price_decimals: number };
    const fmt = (v: number | null) => (v === null || v === undefined ? null : Number(v).toFixed(Math.max(asset.price_decimals ?? 2, 2)));
    // Only the signal's own levels and rule go in: no current market prices, for any market.
    const facts = {
      asset: `${asset.symbol} (${asset.name})`,
      market: asset.asset_class,
      direction: row.direction,
      timeframe: TIMEFRAME_WORDS[row.timeframe] ?? row.timeframe,
      levels: { entry: fmt(row.entry_price), stop: fmt(row.stop_loss), tp1: fmt(row.tp1), tp2: fmt(row.tp2), tp3: fmt(row.tp3) },
      rule: row.rationale,
    };
    const user = `Facts:\n${JSON.stringify(facts)}\n\nWrite the explanation for a part-time trader. Plain text only.`;
    const answer = await ask(prompt.text, user, key);
    if (!answer.text) {
      if (answer.transient) {
        stats.retry += 1;
      } else {
        await db.from('signal_candidates').update({ ai_status: 'failed', ai_facts: facts }).eq('id', row.id);
        stats.rejected += 1;
      }
      if (answer.problem) stats.problems.push(answer.problem);
      continue;
    }
    const checked = checkGeneratedText(answer.text, facts);
    if (!checked.ok) {
      await db.from('signal_candidates').update({ ai_status: 'failed', ai_facts: facts }).eq('id', row.id);
      stats.rejected += 1;
      stats.problems.push(`rejected: ${checked.reason}`);
      continue;
    }
    await db.from('signal_candidates').update({ ai_text: checked.text, ai_status: 'done', ai_version: prompt.version, ai_facts: facts }).eq('id', row.id);
    stats.written += 1;
  }
  return stats;
}

export async function generateCloseTexts(db: Db, key: string) {
  const stats = { written: 0, rejected: 0, retry: 0, problems: [] as string[] };
  if (!key) return { ...stats, note: 'no Gemini key' };
  const prompt = await activePrompt(db);
  if (!prompt) return { ...stats, note: 'no active prompt' };
  const { data: rows, error } = await db
    .from('signals')
    .select('id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, highest_tp, result_r, published_at, entry_reached_at, closed_at, rule, assets!inner (symbol, name, price_decimals)')
    .in('status', ['tp3_hit', 'stopped', 'expired'])
    .is('close_text', null)
    .not('entry_reached_at', 'is', null)
    .gte('closed_at', new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString())
    .eq('is_sample', false)
    .order('closed_at', { ascending: false })
    .limit(3);
  if (error) throw new Error(error.message);
  for (const row of rows ?? []) {
    const asset = row.assets as { symbol: string; name: string; price_decimals: number };
    const { data: events } = await db.from('signal_events').select('kind, price, occurred_at').eq('signal_id', row.id).order('occurred_at');
    const fmt = (v: number | null) => (v === null || v === undefined ? null : Number(v).toFixed(Math.max(asset.price_decimals ?? 2, 2)));
    const start = new Date(row.published_at).getTime();
    const hours = (at: string) => Math.round(((new Date(at).getTime() - start) / 3600000) * 10) / 10;
    const facts = {
      asset: `${asset.symbol} (${asset.name})`,
      direction: row.direction,
      timeframe: TIMEFRAME_WORDS[row.timeframe] ?? row.timeframe,
      levels: { entry: fmt(row.entry_price), stop: fmt(row.stop_loss), tp1: fmt(row.tp1), tp2: fmt(row.tp2), tp3: fmt(row.tp3) },
      what_happened_in_order: (events ?? []).map((e: { kind: string; price: number | null; occurred_at: string }) => ({
        step: e.kind,
        price: fmt(e.price),
        hours_after_publish: hours(e.occurred_at),
      })),
      final: row.status === 'stopped' ? 'stopped out' : row.status === 'expired' ? 'expired' : 'reached the last target',
      highest_target_reached: row.highest_tp,
      result_in_R: Number(row.result_r),
    };
    const user = `Facts (this signal has closed):\n${JSON.stringify(facts)}\n\nSay what happened in the order it happened and what the result was in R. Plain text only.`;
    const answer = await ask(prompt.text, user, key);
    if (!answer.text) {
      if (answer.transient) stats.retry += 1;
      if (answer.problem) stats.problems.push(answer.problem);
      continue;
    }
    const checked = checkGeneratedText(answer.text, facts, 'close');
    if (!checked.ok) {
      stats.rejected += 1;
      stats.problems.push(`rejected: ${checked.reason}`);
      // An empty close_text marks it as rejected so it is not asked for again on every run; the app shows its plain sentence.
      // The rejected draft and the reason are kept for the reviewer.
      await db
        .from('signals')
        .update({ close_text: '', close_text_version: prompt.version, close_text_draft: answer.text, close_text_note: checked.reason, close_text_facts: facts })
        .eq('id', row.id);
      continue;
    }
    // Written as a draft: it is not shown in the app until a person approves it.
    await db
      .from('signals')
      .update({ close_text: checked.text, close_text_version: prompt.version, close_text_draft: null, close_text_note: null, close_text_facts: facts })
      .eq('id', row.id);
    stats.written += 1;
  }
  return stats;
}
