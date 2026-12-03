import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

type AssetMeta = {
  id: string;
  symbol: string;
  asset_class: 'crypto' | 'forex' | 'stock' | 'index' | 'commodity';
  quote_symbol: string | null;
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

// 1. FreeCryptoAPI (crypto prices + technical.signal / rsi)
async function runFreeCryptoApi(supabase: SupabaseClient, assets: AssetMeta[]): Promise<string> {
  const key = Deno.env.get('FREECRYPTO_API_KEY') ?? '';
  if (!key) {
    await reserveOrWarn(supabase, 'freecryptoapi', 0, 'FREECRYPTO_API_KEY not set; falling back to Binance/Bybit');
    return 'skipped (missing key)';
  }

  let updated = 0;
  for (const asset of assets.filter((a) => a.asset_class === 'crypto').slice(0, 10)) {
    if (!(await needsRefresh(supabase, asset.id))) continue;
    if (!(await reserveOrWarn(supabase, 'freecryptoapi', 1))) {
      await reserveOrWarn(supabase, 'freecryptoapi', 0, 'FreeCryptoAPI quota reached; falling back');
      break;
    }

    const base = asset.symbol.split('/')[0];
    try {
      const res = await fetchTimed(`https://api.freecryptoapi.com/v1/getData?symbol=${encodeURIComponent(base)}`, {
        headers: { Authorization: `Bearer ${key}`, 'User-Agent': 'DoonPipeline/1.0' },
      });
      if (res.status === 429 || res.status === 401 || res.status === 403) {
        await reserveOrWarn(supabase, 'freecryptoapi', 0, `FreeCryptoAPI HTTP ${res.status}; falling back`);
        break;
      }
      if (!res.ok) continue;
      const json = await res.json();
      const row = Array.isArray(json?.symbols) ? json.symbols[0] : json?.data ?? json;
      const price = Number(row?.last ?? row?.price ?? 0);
      const change = Number(row?.daily_change_percentage ?? row?.change_24h ?? 0);
      const techSig = String(row?.technical?.signal ?? '').toUpperCase();
      const rsi = Number(row?.technical?.rsi ?? row?.rsi ?? NaN);
      let direction: 'buy' | 'sell' | null = null;
      if (techSig === 'BUY' && (!Number.isFinite(rsi) || rsi < 70)) direction = 'buy';
      if (techSig === 'SELL' && (!Number.isFinite(rsi) || rsi > 30)) direction = 'sell';

      await supabase.rpc('upsert_external_quote_and_candidate', {
        p_asset_id: asset.id,
        p_price: price > 0 ? price : null,
        p_change_pct: Number.isFinite(change) ? change : null,
        p_direction: direction,
        p_rule: direction ? 'freecryptoapi' : null,
        p_rationale: direction ? `FreeCryptoAPI ${techSig} technical alignment${Number.isFinite(rsi) ? ` (RSI ${rsi.toFixed(1)})` : ''}.` : null,
      });
      updated++;
    } catch {
      // Fall back gracefully without breaking the pipeline.
    }
  }
  return `updated ${updated} crypto assets`;
}

// 2. Alpha Vantage (commodities WTI/BRENT/XAU + low-frequency FX/index indicators, <= 25/day)
async function runAlphaVantage(supabase: SupabaseClient, assets: AssetMeta[]): Promise<string> {
  const key = Deno.env.get('ALPHA_VANTAGE_API_KEY') ?? '';
  if (!key) {
    await reserveOrWarn(supabase, 'alphavantage', 0, 'ALPHA_VANTAGE_API_KEY not set; falling back to Twelve Data');
    return 'skipped (missing key)';
  }

  const targets = assets.filter((a) => ['XAU/USD', 'USO', 'BNO', 'SPY', 'EUR/USD'].includes(a.symbol));
  let updated = 0;

  for (const asset of targets) {
    if (!(await needsRefresh(supabase, asset.id))) continue;
    if (!(await reserveOrWarn(supabase, 'alphavantage', 1))) {
      await reserveOrWarn(supabase, 'alphavantage', 0, 'Alpha Vantage 25/day quota reached; falling back');
      break;
    }

    try {
      let url = '';
      if (asset.symbol === 'USO') {
        url = `https://www.alphavantage.co/query?function=WTI&interval=daily&apikey=${key}`;
      } else if (asset.symbol === 'BNO') {
        url = `https://www.alphavantage.co/query?function=BRENT&interval=daily&apikey=${key}`;
      } else if (asset.symbol === 'XAU/USD') {
        url = `https://www.alphavantage.co/query?function=CURRENCY_EXCHANGE_RATE&from_currency=XAU&to_currency=USD&apikey=${key}`;
      } else if (asset.symbol === 'EUR/USD') {
        url = `https://www.alphavantage.co/query?function=RSI&symbol=EURUSD&interval=60min&time_period=14&series_type=close&apikey=${key}`;
      } else {
        url = `https://www.alphavantage.co/query?function=EMA&symbol=${asset.symbol}&interval=60min&time_period=20&series_type=close&apikey=${key}`;
      }

      const res = await fetchTimed(url, { headers: { 'User-Agent': 'DoonPipeline/1.0' } });
      if (res.status === 429 || res.status === 403) {
        await reserveOrWarn(supabase, 'alphavantage', 0, `Alpha Vantage HTTP ${res.status}; falling back`);
        break;
      }
      if (!res.ok) continue;
      const json = await res.json();
      if (json?.Note || json?.Information) {
        await reserveOrWarn(supabase, 'alphavantage', 0, 'Alpha Vantage rate-limit notice received');
        break;
      }

      let price = 0;
      if (json?.['Realtime Currency Exchange Rate']?.['5. Exchange Rate']) {
        price = Number(json['Realtime Currency Exchange Rate']['5. Exchange Rate']);
      } else if (Array.isArray(json?.data) && json.data[0]?.value) {
        price = Number(json.data[0].value);
      }
      if (price > 0) {
        await supabase.rpc('upsert_external_quote_and_candidate', {
          p_asset_id: asset.id,
          p_price: price,
        });
        updated++;
      }
    } catch {
      // Fall back gracefully.
    }
  }
  return `updated ${updated} assets`;
}

// 3. Finnhub (US stocks, index ETFs SPY/QQQ, major FX via quote + technical-indicator)
async function runFinnhub(supabase: SupabaseClient, assets: AssetMeta[]): Promise<string> {
  const key = Deno.env.get('FINNHUB_API_KEY') ?? '';
  if (!key) {
    await reserveOrWarn(supabase, 'finnhub', 0, 'FINNHUB_API_KEY not set; falling back to Twelve Data');
    return 'skipped (missing key)';
  }

  const targets = assets.filter((a) => a.asset_class === 'stock' || a.asset_class === 'index' || a.asset_class === 'forex').slice(0, 12);
  let updated = 0;

  for (const asset of targets) {
    if (!(await needsRefresh(supabase, asset.id))) continue;
    if (!(await reserveOrWarn(supabase, 'finnhub', 2))) {
      await reserveOrWarn(supabase, 'finnhub', 0, 'Finnhub quota reached; falling back');
      break;
    }

    const fhSymbol =
      asset.asset_class === 'forex'
        ? `OANDA:${asset.symbol.replace('/', '_')}`
        : asset.symbol;

    try {
      const [qRes, tRes] = await Promise.all([
        fetchTimed(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(fhSymbol)}&token=${key}`),
        fetchTimed(`https://finnhub.io/api/v1/scan/technical-indicator?symbol=${encodeURIComponent(fhSymbol)}&resolution=60&token=${key}`),
      ]);
      if (qRes.status === 429 || tRes.status === 429 || qRes.status === 401 || qRes.status === 403) {
        await reserveOrWarn(supabase, 'finnhub', 0, `Finnhub HTTP ${qRes.status === 429 || tRes.status === 429 ? 429 : qRes.status}; falling back`);
        break;
      }
      const qJson = qRes.ok ? await qRes.json() : null;
      const tJson = tRes.ok ? await tRes.json() : null;
      const price = Number(qJson?.c ?? 0);
      const changePct = Number(qJson?.dp ?? 0);
      const sigStr = String(tJson?.technicalAnalysis?.signal ?? '').toLowerCase();
      const direction: 'buy' | 'sell' | null = sigStr === 'buy' ? 'buy' : sigStr === 'sell' ? 'sell' : null;

      if (price > 0) {
        await supabase.rpc('upsert_external_quote_and_candidate', {
          p_asset_id: asset.id,
          p_price: price,
          p_change_pct: Number.isFinite(changePct) ? changePct : null,
          p_direction: direction,
          p_rule: direction ? 'finnhub_tech' : null,
          p_rationale: direction ? `Finnhub aggregate 1H technical indicator (${sigStr.toUpperCase()}).` : null,
        });
        updated++;
      }
    } catch {
      // Fall back gracefully.
    }
  }
  return `updated ${updated} assets`;
}

export async function ingestExternalProviders(supabase: SupabaseClient): Promise<ProviderSummary> {
  const { data: assets, error: assetsError } = await supabase
    .from('assets')
    .select('id, symbol, asset_class, quote_symbol')
    .eq('is_active', true);
  if (assetsError) throw new Error(`assets query: ${assetsError.message}`);

  const list = (assets ?? []) as AssetMeta[];
  // One provider failing must not hide what the others did.
  const settled = await Promise.allSettled([
    runFreeCryptoApi(supabase, list),
    runAlphaVantage(supabase, list),
    runFinnhub(supabase, list),
  ]);
  const [freecryptoapi, alphavantage, finnhub] = settled.map((r) =>
    r.status === 'fulfilled' ? r.value : `failed: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`,
  );

  return { freecryptoapi, alphavantage, finnhub };
}
