import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { generateExplanations, generateCloseTexts, flushRequestLog } from './ai-text.ts';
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

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

type StepResult = { status: 'success' | 'skipped' | 'failed'; data?: unknown; error?: string };

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const startedAt = new Date().toISOString();
  const results: Record<string, StepResult> = {};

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

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false },
    });

    // Helper to safely execute an RPC step without crashing the pipeline
    async function runRpc(stepName: string, rpcName: string, params?: Record<string, unknown>) {
      try {
        const { data, error } = await supabase.rpc(rpcName, params ?? {});
        if (error) {
          results[stepName] = { status: 'failed', error: error.message };
        } else {
          results[stepName] = { status: 'success', data };
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        results[stepName] = { status: 'failed', error: msg };
      }
    }

    // 1. Ingest candles (crypto from Binance/Bybit + stocks/forex from Twelve Data within budget)
    await runRpc('ingest_candles', 'ingest_candles');

    // 1b. Modular free-tier external adapters (FreeCryptoAPI, Alpha Vantage, Finnhub) with TTL cache
    try {
      results['external_providers'] = { status: 'success', data: await ingestExternalProviders(supabase) };
    } catch (extErr: unknown) {
      results['external_providers'] = {
        status: 'failed',
        error: extErr instanceof Error ? extErr.message : String(extErr),
      };
    }

    // 2. Evaluate rule engine on freshly closed candles (EMA cross, 20-bar breakout)
    await runRpc('collect_candidates', 'collect_candidates');

    // 3. Vet pending candidates (auto-promotes to 'accepted' and calls publish_approved when auto_publish = true)
    await runRpc('vet_pending', 'vet_pending');

    // 4. Publish any remaining approved candidates
    await runRpc('publish_approved', 'publish_approved');

    // 4b. The explanation is written after the signal is published. The facts are already stored with the candidate and the signal is already
    //     live with them; this tries to add the words, then retries the ones that are due. A signal never waits for its text.
    try {
      results['ai_explanations'] = { status: 'success', data: await generateExplanations(supabase, geminiKey) };
    } catch (aiErr: unknown) {
      results['ai_explanations'] = { status: 'failed', error: aiErr instanceof Error ? aiErr.message : String(aiErr) };
    }

    // 5. Track outcomes for active signals (TP1, TP2, TP3, Stop Loss, Expiry)
    await runRpc('track_outcomes', 'track_outcomes');

    // 6. Detect move and economic event alerts
    await runRpc('detect_alerts', 'run_alert_detector');

    // 7. Dispatch pending push notifications
    await runRpc('dispatch_pushes', 'dispatch_pending_pushes');

    // 8. How a signal closed: written once, when it closes.
    try {
      results['ai_close_text'] = { status: 'success', data: await generateCloseTexts(supabase, geminiKey) };
    } catch (aiErr: unknown) {
      results['ai_close_text'] = { status: 'failed', error: aiErr instanceof Error ? aiErr.message : String(aiErr) };
    }
    await flushRequestLog(supabase);

    // 9. The Bitcoin fear and greed index, at most once every three hours. A failure here never touches signals.
    try {
      const fetchJson = async (url: string) => {
        const response = await fetchWithTimeout(url, { headers: { accept: 'application/json' } });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      };
      const outcome = await refreshSentiment(supabase as unknown as Parameters<typeof refreshSentiment>[0], fetchJson);
      results['sentiment'] = { status: outcome.status === 'failed' || outcome.status === 'bad_answer' ? 'failed' : 'success', data: outcome };
    } catch (sentimentErr: unknown) {
      results['sentiment'] = { status: 'failed', error: sentimentErr instanceof Error ? sentimentErr.message : String(sentimentErr) };
    }

    return new Response(
      JSON.stringify(
        {
          success: true,
          started_at: startedAt,
          completed_at: new Date().toISOString(),
          results,
        },
        null,
        2
      ),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return new Response(
      JSON.stringify(
        {
          success: false,
          started_at: startedAt,
          completed_at: new Date().toISOString(),
          error: message,
          results,
        },
        null,
        2
      ),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 500,
      }
    );
  }
});
