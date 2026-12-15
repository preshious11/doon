import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import type { Database } from '../../../src/lib/database.generated.ts';

import { generateExplanations, generateCloseTexts, flushRequestLog, type RequestLog } from './ai-text.ts';
import { ingestExternalProviders } from './providers.ts';
import { refreshSentiment } from './sentiment.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? 'null',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== "POST") return new Response(null, { status: 405 });

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const cronSecret = Deno.env.get('CRON_SECRET') ?? '';
    const geminiKey = Deno.env.get('GEMINI_API_KEY') || Deno.env.get('AI_API_KEY') || '';

    const authHeader = req.headers.get('authorization') ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const authorized =
      (supabaseServiceKey.length > 0 && timingSafeEqual(token, supabaseServiceKey)) ||
      (cronSecret.length > 0 && timingSafeEqual(token, cronSecret));

    if (!authorized) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!supabaseUrl || !supabaseServiceKey) {
      return new Response(JSON.stringify({ error: 'Service misconfigured' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    let body: unknown;
    try { body = await req.json(); } catch { return new Response(null, { status: 400 }); }
    const candidate = body && typeof body === 'object' && 'run_id' in body ? body.run_id : null;
    if (typeof candidate !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(candidate)) {
      return new Response(null, { status: 400 });
    }
    const run = candidate;
    const supabase = createClient<Database>(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false },
      global: { headers: { 'x-doon-run': run } },
    });
    const started = await supabase.rpc('pipeline_start', { p_run: run });
    if (started.error || typeof started.data !== 'boolean') throw new Error('start_failed');
    if (!started.data) return Response.json({ run_id: run, state: 'not_acquired' }, { status: 409 });

    const diagnostics: RequestLog = [];
    type Counts = { stored: number; failed: number; skipped?: number; attempted?: number; rate_limited?: number };
    const optional: Record<string, Counts & { state: string; ms: number }> = {};

    async function runRpc(name: string) {
      const { data, error } = await supabase.rpc('pipeline_stage', { p_run: run, p_stage: name });
      if (error || data !== true) throw new Error('stage_unavailable');
    }

    async function measure(name: string, operation: () => Promise<Counts>) {
      const start = performance.now();
      let counts: Counts;
      try {
        counts = await operation();
      } catch {
        counts = { stored: 0, failed: 1 };
      }
      let state = 'success';
      if (counts.failed || counts.rate_limited) state = 'failed';
      else if (counts.skipped && !counts.stored) state = 'skipped';
      optional[name] = { ...counts, state, ms: Math.round(performance.now() - start) };
    }

    await runRpc('ingest_candles');
    await measure('external_providers', () => ingestExternalProviders(supabase));
    await runRpc('collect_candidates');
    await runRpc('vet_pending');
    await runRpc('publish_approved');
    await measure('ai_explanations', async () => {
      const report = await generateExplanations(supabase, geminiKey, diagnostics);
      const { fresh, retry } = report;
      return {
        attempted: fresh.tried + retry.tried,
        stored: fresh.ready + retry.ready,
        rate_limited: fresh.limited + retry.limited,
        failed: fresh.failed + retry.failed + fresh.waiting + retry.waiting - fresh.limited - retry.limited,
        skipped: Number('note' in report && Boolean(report.note)),
      };
    });
    await runRpc('track_outcomes');
    await runRpc('detect_alerts');
    await runRpc('dispatch_pushes');
    await measure('ai_close_text', async () => {
      const stats = await generateCloseTexts(supabase, geminiKey, diagnostics);
      return { attempted: stats.tried, stored: stats.ready, rate_limited: stats.limited,
        failed: stats.failed + stats.waiting - stats.limited, skipped: Number(Boolean(stats.note)) };
    });
    try {
      await flushRequestLog(supabase, diagnostics);
    } catch {
      optional.ai_explanations.state = 'failed';
      optional.ai_explanations.failed++;
    }
    await measure('sentiment', async () => {
      const result = await refreshSentiment(supabase as unknown as Parameters<typeof refreshSentiment>[0], async url => {
        const response = await fetchWithTimeout(url);
        if (!response.ok) throw new Error('provider_unavailable');
        return response.json();
      });
      return { attempted: Number(result.status !== 'fresh'), stored: Number(result.status === 'stored'),
        failed: Number(['failed', 'bad_answer'].includes(result.status)), skipped: Number(result.status === 'fresh') };
    });
    const completed = await supabase.rpc('pipeline_finish', { p_run: run, p_optional: optional });
    const state = completed.data;
    if (completed.error || state === null || !['success', 'zero_work', 'partial_failure', 'required_failure', 'lease_lost'].includes(state)) {
      throw new Error('finish_failed');
    }
    const status = state === 'required_failure' ? 503 : state === 'lease_lost' ? 409 : 200;
    return Response.json({ run_id: run, state }, { status });
  } catch {
    return Response.json({ error: 'pipeline_unavailable' }, { status: 503 });
  }
});
