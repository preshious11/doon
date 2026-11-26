import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { ingestExternalProviders } from './providers.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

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
    const geminiKey =
      Deno.env.get('GEMINI_API_KEY') ||
      Deno.env.get('EXPO_PUBLIC_AI_API_KEY') ||
      Deno.env.get('AI_API_KEY') ||
      '';

    if (!supabaseUrl || !supabaseServiceKey) {
      throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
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

    // 5. Track outcomes for active signals (TP1, TP2, TP3, Stop Loss, Expiry)
    await runRpc('track_outcomes', 'track_outcomes');

    // 6. Detect move and economic event alerts
    await runRpc('detect_alerts', 'run_alert_detector');

    // 7. Dispatch pending push notifications
    await runRpc('dispatch_pushes', 'dispatch_pending_pushes');

    // 8. AI Rationale & Sentiment Enrichment (Non-blocking free-tier safe layer)
    if (geminiKey) {
      try {
        // Find active non-sample signals that haven't been enriched yet
        const { data: signalsToEnrich, error: sigError } = await supabase
          .from('signals')
          .select(`
            id,
            asset_id,
            direction,
            timeframe,
            entry_price,
            reason,
            rule,
            assets!inner (
              symbol,
              name,
              asset_class
            )
          `)
          .eq('is_sample', false)
          .eq('status', 'active')
          .eq('ai_enriched', false)
          .order('published_at', { ascending: false })
          .limit(5);

        if (sigError) {
          results['ai_enrichment'] = { status: 'failed', error: sigError.message };
        } else if (!signalsToEnrich || signalsToEnrich.length === 0) {
          results['ai_enrichment'] = { status: 'skipped', data: 'No unenriched active signals' };
        } else {
          let enrichedCount = 0;

          for (const item of signalsToEnrich) {
            const asset = item.assets as unknown as { symbol: string; name: string; asset_class: string };
            const assetId = item.asset_id;

            // Fetch recent news articles matching this asset
            const { data: newsLinks } = await supabase
              .from('news_article_assets')
              .select('news_articles ( title, summary )')
              .eq('asset_id', assetId)
              .limit(3);

            const headlines: string[] = [];
            if (newsLinks && Array.isArray(newsLinks)) {
              for (const link of newsLinks) {
                const article = link.news_articles as unknown as { title: string; summary: string | null };
                if (article?.title) {
                  headlines.push(article.title);
                }
              }
            }

            const prompt = `You are a financial analyst writing a rationale for a trading signal on Doon.
Asset: ${asset?.symbol ?? 'Asset'} (${asset?.name ?? ''}, ${asset?.asset_class ?? ''})
Direction: ${String(item.direction).toUpperCase()}
Timeframe: ${item.timeframe}
Technical Trigger: ${item.rule ?? 'Technical rule'} - ${item.reason ?? ''}
${headlines.length > 0 ? `Recent News Headlines:\n- ${headlines.join('\n- ')}` : 'Recent News: No asset-specific headlines; broader sector sentiment applies.'}

Write a concise, professional 2-sentence trade rationale combining the technical setup with current market context and sentiment.
Do not use markdown formatting, bullet points, asterisks, or quotes. Output exactly 2 sentences.`;

            const geminiRes = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  contents: [{ parts: [{ text: prompt }] }],
                  generationConfig: {
                    temperature: 0.3,
                    maxOutputTokens: 120,
                  },
                }),
              }
            );

            if (geminiRes.ok) {
              const geminiData = await geminiRes.json();
              const aiText =
                geminiData?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();

              if (aiText && aiText.length > 15) {
                await supabase
                  .from('signals')
                  .update({
                    reason: aiText,
                    ai_enriched: true,
                  })
                  .eq('id', item.id);
                enrichedCount++;
              }
            } else {
              console.warn(`Gemini API returned status ${geminiRes.status}: ${await geminiRes.text()}`);
            }
          }

          results['ai_enrichment'] = {
            status: 'success',
            data: { enriched_count: enrichedCount, total_evaluated: signalsToEnrich.length },
          };
        }
      } catch (aiErr: unknown) {
        const msg = aiErr instanceof Error ? aiErr.message : String(aiErr);
        results['ai_enrichment'] = { status: 'failed', error: msg };
      }
    } else {
      results['ai_enrichment'] = {
        status: 'skipped',
        data: 'GEMINI_API_KEY not configured. Deterministic rule rationales preserved.',
      };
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
