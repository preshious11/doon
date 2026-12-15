import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

type AssetMeta = {
  id: string;
  symbol: string;
  asset_class: 'crypto' | 'forex' | 'stock' | 'index' | 'commodity';
  quote_symbol: string | null;
  kind: 'spot' | 'proxy';
};

export type ProviderSummary = {
  freecryptoapi: string;
  alphavantage: string;
  finnhub: string;
};

async function fetchTimed(url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function needsRefresh(supabase: SupabaseClient, assetId: string): Promise<boolean> {
  const { data } = await supabase.rpc('asset_needs_refresh', { p_asset_id: assetId });
  return Boolean(data);
}

async function reserveOrWarn(
  supabase: SupabaseClient,
  provider: string,
  credits: number,
  alertMsg?: string,
): Promise<boolean> {
  const { data } = await supabase.rpc('record_provider_call', {
    p_provider: provider,
    p_credits: credits,
    p_alert_msg: alertMsg ?? null,
  });
  return Boolean(data);
}

// Finnhub's stock quote can provide an instrument-specific UNIX observation time.
async function runFinnhub(supabase: SupabaseClient, assets: AssetMeta[]): Promise<string> {
  const key = Deno.env.get('FINNHUB_API_KEY') ?? '';
  if (!key) {
    await reserveOrWarn(supabase, 'finnhub', 0, 'FINNHUB_API_KEY not set; falling back to Twelve Data');
    return 'skipped (missing key)';
  }

  const targets = assets.filter((a) => (a.asset_class === 'stock' || a.kind === 'proxy') && a.quote_symbol === a.symbol).slice(0, 12);
  let updated = 0;

  for (const asset of targets) {
    if (!(await needsRefresh(supabase, asset.id))) continue;
    if (!(await reserveOrWarn(supabase, 'finnhub', 1))) {
      await reserveOrWarn(supabase, 'finnhub', 0, 'Finnhub quota reached; falling back');
      break;
    }

    try {
      const response = await fetchTimed('https://finnhub.io/api/v1/quote?symbol='
        + encodeURIComponent(asset.symbol) + '&token=' + key);
      if (response.status === 429 || response.status === 401 || response.status === 403) {
        await reserveOrWarn(supabase, 'finnhub', 0, 'Finnhub HTTP ' + response.status + '; falling back');
        break;
      }
      if (!response.ok) continue;
      const arrivedAt = new Date().toISOString();
      const quote = await response.json();
      if (!Number.isFinite(quote?.c) || quote.c <= 0 || !Number.isSafeInteger(quote?.t)) continue;
      const { data, error } = await supabase.rpc('store_finnhub_stock_quote', {
        p_asset: asset.id,
        p_symbol: asset.symbol,
        p_price: quote.c,
        p_change: Number.isFinite(quote.dp) ? quote.dp : null,
        p_timestamp: quote.t,
        p_arrived: arrivedAt,
      });
      if (error) return 'failed to store verified Finnhub quote';
      if (data === true) updated++;
    } catch {
      // Fall back gracefully.
    }
  }
  return `updated ${updated} assets`;
}

export async function ingestExternalProviders(supabase: SupabaseClient): Promise<ProviderSummary> {
  const { data: assets, error: assetsError } = await supabase
    .from('assets')
    .select('id, symbol, asset_class, quote_symbol, kind')
    .eq('is_active', true);
  if (assetsError) throw new Error(`assets query: ${assetsError.message}`);

  // The reviewed FreeCryptoAPI adapter does not establish pair and observation identity.
  // Commodity benchmark values from Alpha Vantage cannot price USO or BNO ETF shares.
  return {
    freecryptoapi: 'unavailable: market observation or pair not verified',
    alphavantage: 'unavailable: observation identity not verified for the configured instruments',
    finnhub: await runFinnhub(supabase, (assets ?? []) as AssetMeta[]),
  };
}
