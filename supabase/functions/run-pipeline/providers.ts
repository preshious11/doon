import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import type { Database } from '../../../src/lib/database.generated.ts';

type AssetMeta = {
  id: string;
  symbol: string;
  asset_class: 'crypto' | 'forex' | 'stock' | 'index' | 'commodity';
  quote_symbol: string | null;
  kind: 'spot' | 'proxy';
};

type Counts = { attempted: number; stored: number; failed: number; rate_limited: number; skipped: number };
const counts = (): Counts => ({ attempted: 0, stored: 0, failed: 0, rate_limited: 0, skipped: 0 });

async function fetchTimed(url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function needsRefresh(supabase: SupabaseClient<Database>, assetId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('asset_needs_refresh', { p_asset_id: assetId });
  if (error) throw new Error('provider_rpc_failed');
  if (typeof data !== 'boolean') throw new Error('provider_rpc_failed');
  return data;
}

async function reserveOrWarn(
  supabase: SupabaseClient<Database>,
  provider: string,
  credits: number,
  alertMsg?: string,
): Promise<boolean> {
  const { data, error } = await supabase.rpc('record_provider_call', {
    p_provider: provider,
    p_credits: credits,
    p_alert_msg: alertMsg,
  });
  if (error) throw new Error('provider_rpc_failed');
  if (typeof data !== 'boolean') throw new Error('provider_rpc_failed');
  return data;
}

// Finnhub's stock quote can provide an instrument-specific UNIX observation time.
async function runFinnhub(supabase: SupabaseClient<Database>, assets: AssetMeta[], result: Counts): Promise<void> {
  const targets = assets.filter(a => (a.asset_class === 'stock' || a.kind === 'proxy') && a.quote_symbol === a.symbol).slice(0, 12);
  const key = Deno.env.get('FINNHUB_API_KEY') ?? '';
  if (!key) {
    result.skipped += targets.length;
    if (targets.length) await reserveOrWarn(supabase, 'finnhub', 0, 'FINNHUB_API_KEY not set; falling back to Twelve Data');
    return;
  }
  for (const [index, asset] of targets.entries()) {
    try {
      if (!(await needsRefresh(supabase, asset.id))) { result.skipped++; continue; }
      if (!(await reserveOrWarn(supabase, 'finnhub', 1))) {
        result.rate_limited++;
        result.skipped += targets.length - index - 1;
        await reserveOrWarn(supabase, 'finnhub', 0, 'Finnhub quota reached; falling back');
        break;
      }
      result.attempted++;
      const response = await fetchTimed('https://finnhub.io/api/v1/quote?symbol='
        + encodeURIComponent(asset.symbol) + '&token=' + key);
      if ([429, 401, 403].includes(response.status)) {
        if (response.status === 429) result.rate_limited++; else result.failed++;
        result.skipped += targets.length - index - 1;
        await reserveOrWarn(supabase, 'finnhub', 0, 'Finnhub HTTP ' + response.status + '; falling back');
        break;
      }
      if (!response.ok) { result.failed++; continue; }
      const arrivedAt = new Date();
      const quote = await response.json();
      if (!Number.isFinite(quote?.c) || quote.c <= 0 || !Number.isSafeInteger(quote?.t)
          || quote.t <= 0 || quote.t * 1000 > arrivedAt.getTime()) {
        result.failed++;
        continue;
      }
      const { data, error } = await supabase.rpc('store_finnhub_stock_quote', {
        p_asset: asset.id,
        p_symbol: asset.symbol,
        p_price: quote.c,
        p_change: Number.isFinite(quote.dp) ? quote.dp : null,
        p_timestamp: quote.t,
        p_arrived: arrivedAt.toISOString(),
      });
      if (error) result.failed++;
      else if (data === true) result.stored++;
      else result.skipped++;
    } catch {
      result.failed++;
    }
  }
}

export async function ingestExternalProviders(supabase: SupabaseClient<Database>): Promise<Counts & { providers: Record<string, Counts> }> {
  const { data: assets, error: assetsError } = await supabase
    .from('assets')
    .select('id, symbol, asset_class, quote_symbol, kind')
    .eq('is_active', true);
  if (assetsError) throw new Error('assets_query_failed');

  const list = (assets ?? []) as AssetMeta[];
  const providers = { freecryptoapi: counts(), alphavantage: counts(), finnhub: counts() };
  // These feeds cannot currently establish a verified observation for the configured instruments.
  providers.freecryptoapi.skipped = list.filter(a => a.asset_class === 'crypto').length;
  providers.alphavantage.skipped = list.filter(a => a.symbol === 'USO' || a.symbol === 'BNO').length;
  providers.finnhub.skipped = list.filter(a => a.asset_class === 'forex'
    || ((a.asset_class === 'stock' || a.kind === 'proxy') && a.quote_symbol !== a.symbol)).length;
  await runFinnhub(supabase, list, providers.finnhub);
  const totals = counts();
  for (const provider of Object.values(providers)) {
    for (const field of Object.keys(totals) as (keyof Counts)[]) totals[field] += provider[field];
  }
  return { ...totals, providers };
}
