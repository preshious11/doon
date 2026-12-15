import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

type AssetMeta = {
  id: string;
  symbol: string;
  asset_class: 'crypto' | 'forex' | 'stock' | 'index' | 'commodity';
  quote_symbol: string | null;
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

async function needsRefresh(supabase: SupabaseClient, assetId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('asset_needs_refresh', { p_asset_id: assetId });
  if (error) throw new Error('provider_rpc_failed');
  return Boolean(data);
}

async function reserveOrWarn(
  supabase: SupabaseClient,
  provider: string,
  credits: number,
  alertMsg?: string,
): Promise<boolean> {
  const { data, error } = await supabase.rpc('record_provider_call', {
    p_provider: provider,
    p_credits: credits,
    p_alert_msg: alertMsg ?? null,
  });
  if (error) throw new Error('provider_rpc_failed');
  return Boolean(data);
}

// 1. FreeCryptoAPI (crypto prices + technical.signal / rsi)
async function runFreeCryptoApi(supabase: SupabaseClient, assets: AssetMeta[], result: Counts): Promise<void> {
  const key = Deno.env.get('FREECRYPTO_API_KEY') ?? '';
  if (!key) {
    await reserveOrWarn(supabase, 'freecryptoapi', 0, 'FREECRYPTO_API_KEY not set; falling back to Binance/Bybit');
    result.skipped++; return;
  }

  for (const asset of assets.filter((a) => a.asset_class === 'crypto').slice(0, 10)) {
    if (!(await needsRefresh(supabase, asset.id))) { result.skipped++; continue; }
    if (!(await reserveOrWarn(supabase, 'freecryptoapi', 1))) {
      await reserveOrWarn(supabase, 'freecryptoapi', 0, 'FreeCryptoAPI quota reached; falling back');
      result.rate_limited++; break;
    }

    const base = asset.symbol.split('/')[0];
    result.attempted++;
    try {
      const res = await fetchTimed(`https://api.freecryptoapi.com/v1/getData?symbol=${encodeURIComponent(base)}`, {
        headers: { Authorization: `Bearer ${key}`, 'User-Agent': 'DoonPipeline/1.0' },
      });
      if (res.status === 429 || res.status === 401 || res.status === 403) {
        await reserveOrWarn(supabase, 'freecryptoapi', 0, `FreeCryptoAPI HTTP ${res.status}; falling back`);
        if (res.status === 429) result.rate_limited++; else result.failed++;
        break;
      }
      if (!res.ok) { result.failed++; continue; }
      const json = await res.json();
      const row = Array.isArray(json?.symbols) ? json.symbols[0] : json?.data ?? json;
      const price = Number(row?.last ?? row?.price ?? 0);
      const change = Number(row?.daily_change_percentage ?? row?.change_24h ?? 0);
      const techSig = String(row?.technical?.signal ?? '').toUpperCase();
      const rsi = Number(row?.technical?.rsi ?? row?.rsi ?? NaN);
      let direction: 'buy' | 'sell' | null = null;
      if (techSig === 'BUY' && (!Number.isFinite(rsi) || rsi < 70)) direction = 'buy';
      if (techSig === 'SELL' && (!Number.isFinite(rsi) || rsi > 30)) direction = 'sell';

      if (!(Number.isFinite(price) && price > 0)) { result.failed++; continue; }
      const { error } = await supabase.rpc('upsert_external_quote_and_candidate', {
        p_asset_id: asset.id,
        p_price: price,
        p_change_pct: Number.isFinite(change) ? change : null,
        p_direction: direction,
        p_rule: direction ? 'freecryptoapi' : null,
        p_rationale: direction ? `FreeCryptoAPI ${techSig} technical alignment${Number.isFinite(rsi) ? ` (RSI ${rsi.toFixed(1)})` : ''}.` : null,
      });
      if (error) result.failed++; else result.stored++;
    } catch {
      result.failed++;
      // Fall back gracefully without breaking the pipeline.
    }
  }
}

// 2. Alpha Vantage (commodities WTI/BRENT/XAU + low-frequency FX/index indicators, <= 25/day)
async function runAlphaVantage(supabase: SupabaseClient, assets: AssetMeta[], result: Counts): Promise<void> {
  const key = Deno.env.get('ALPHA_VANTAGE_API_KEY') ?? '';
  if (!key) {
    await reserveOrWarn(supabase, 'alphavantage', 0, 'ALPHA_VANTAGE_API_KEY not set; falling back to Twelve Data');
    result.skipped++; return;
  }

  const targets = assets.filter((a) => ['XAU/USD', 'USO', 'BNO', 'SPY', 'EUR/USD'].includes(a.symbol));

  for (const asset of targets) {
    if (!(await needsRefresh(supabase, asset.id))) { result.skipped++; continue; }
    if (!(await reserveOrWarn(supabase, 'alphavantage', 1))) {
      await reserveOrWarn(supabase, 'alphavantage', 0, 'Alpha Vantage 25/day quota reached; falling back');
      result.rate_limited++; break;
    }

    result.attempted++;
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
        if (res.status === 429) result.rate_limited++; else result.failed++;
        break;
      }
      if (!res.ok) { result.failed++; continue; }
      const json = await res.json();
      if (json?.Note || json?.Information) {
        await reserveOrWarn(supabase, 'alphavantage', 0, 'Alpha Vantage rate-limit notice received');
        result.rate_limited++;
        break;
      }

      let price = 0;
      if (json?.['Realtime Currency Exchange Rate']?.['5. Exchange Rate']) {
        price = Number(json['Realtime Currency Exchange Rate']['5. Exchange Rate']);
      } else if (Array.isArray(json?.data) && json.data[0]?.value) {
        price = Number(json.data[0].value);
      }
      if (Number.isFinite(price) && price > 0) {
        const { error } = await supabase.rpc('upsert_external_quote_and_candidate', {
          p_asset_id: asset.id,
          p_price: price,
        });
        if (error) result.failed++; else result.stored++;
      } else result.failed++;
    } catch {
      result.failed++;
      // Fall back gracefully.
    }
  }
}

// 3. Finnhub (US stocks, index ETFs SPY/QQQ, major FX via quote + technical-indicator)
async function runFinnhub(supabase: SupabaseClient, assets: AssetMeta[], result: Counts): Promise<void> {
  const key = Deno.env.get('FINNHUB_API_KEY') ?? '';
  if (!key) {
    await reserveOrWarn(supabase, 'finnhub', 0, 'FINNHUB_API_KEY not set; falling back to Twelve Data');
    result.skipped++; return;
  }

  const targets = assets.filter((a) => a.asset_class === 'stock' || a.asset_class === 'index' || a.asset_class === 'forex').slice(0, 12);

  for (const asset of targets) {
    if (!(await needsRefresh(supabase, asset.id))) { result.skipped++; continue; }
    if (!(await reserveOrWarn(supabase, 'finnhub', 2))) {
      await reserveOrWarn(supabase, 'finnhub', 0, 'Finnhub quota reached; falling back');
      result.rate_limited++; break;
    }

    const fhSymbol =
      asset.asset_class === 'forex'
        ? `OANDA:${asset.symbol.replace('/', '_')}`
        : asset.symbol;

    result.attempted++;
    try {
      const [qRes, tRes] = await Promise.all([
        fetchTimed(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(fhSymbol)}&token=${key}`),
        fetchTimed(`https://finnhub.io/api/v1/scan/technical-indicator?symbol=${encodeURIComponent(fhSymbol)}&resolution=60&token=${key}`),
      ]);
      if (qRes.status === 429 || tRes.status === 429 || qRes.status === 401 || qRes.status === 403) {
        await reserveOrWarn(supabase, 'finnhub', 0, `Finnhub HTTP ${qRes.status === 429 || tRes.status === 429 ? 429 : qRes.status}; falling back`);
        if (qRes.status === 429 || tRes.status === 429) result.rate_limited++; else result.failed++;
        break;
      }
      if (!qRes.ok || !tRes.ok) { result.failed++; continue; }
      const qJson = qRes.ok ? await qRes.json() : null;
      const tJson = tRes.ok ? await tRes.json() : null;
      const price = Number(qJson?.c ?? 0);
      const changePct = Number(qJson?.dp ?? 0);
      const sigStr = String(tJson?.technicalAnalysis?.signal ?? '').toLowerCase();
      const direction: 'buy' | 'sell' | null = sigStr === 'buy' ? 'buy' : sigStr === 'sell' ? 'sell' : null;

      if (Number.isFinite(price) && price > 0) {
        const { error } = await supabase.rpc('upsert_external_quote_and_candidate', {
          p_asset_id: asset.id,
          p_price: price,
          p_change_pct: Number.isFinite(changePct) ? changePct : null,
          p_direction: direction,
          p_rule: direction ? 'finnhub_tech' : null,
          p_rationale: direction ? `Finnhub aggregate 1H technical indicator (${sigStr.toUpperCase()}).` : null,
        });
        if (error) result.failed++; else result.stored++;
      } else result.failed++;
    } catch {
      result.failed++;
      // Fall back gracefully.
    }
  }
}

export async function ingestExternalProviders(supabase: SupabaseClient): Promise<Counts & { providers: Record<string, Counts> }> {
  const { data: assets, error: assetsError } = await supabase
    .from('assets')
    .select('id, symbol, asset_class, quote_symbol')
    .eq('is_active', true);
  if (assetsError) throw new Error('assets_query_failed');

  const list = (assets ?? []) as AssetMeta[];
  // One provider failing must not hide what the others did.
  const providers = { freecryptoapi: counts(), alphavantage: counts(), finnhub: counts() };
  const adapters = { freecryptoapi: runFreeCryptoApi, alphavantage: runAlphaVantage, finnhub: runFinnhub };
  await Promise.all((Object.keys(providers) as (keyof typeof providers)[]).map(async name => {
    try {
      await adapters[name](supabase, list, providers[name]);
    } catch {
      providers[name].failed++;
    }
  }));
  const totals = counts();
  for (const provider of Object.values(providers)) {
    for (const field of Object.keys(totals) as (keyof Counts)[]) totals[field] += provider[field];
  }
  return { ...totals, providers };
}
