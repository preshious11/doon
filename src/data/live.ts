import { useSyncExternalStore } from 'react';

import type { AssetRow } from './store';

// Cached prices from Supabase (`latest_prices` + Realtime). The app never calls external market APIs directly.

type Quote = { price: number; change: number; observedAt: string; revision: number };

const quotes = new Map<string, Quote>();
const listeners = new Set<() => void>();
let version = 0;

function notify() {
  version += 1;
  listeners.forEach((listener) => listener());
}

export const quoteSnapshot = () => version;

export function startLive(list: AssetRow[], requestedAt = version) {
  const initial = new Set(list.map((asset) => asset.symbol));
  for (const symbol of quotes.keys()) if (!initial.has(symbol)) quotes.delete(symbol);
  for (const asset of list) {
    const quote = asset.latest_prices;
    if (quote && !quote.is_sample && quote.observed_at) {
      storeQuote(asset.symbol, Number(quote.price), quote.change_24h_pct, quote.observed_at);
    } else {
      const previous = quotes.get(asset.symbol);
      if (previous && previous.revision <= requestedAt) quotes.delete(asset.symbol);
    }
  }
  notify();
}

export function stopLive() {
  quotes.clear();
}

// Tells screens the catalogue changed (a new signal, price, or headline arrived), so they redraw.
export function touch() {
  notify();
}

function storeQuote(symbol: string, price: number, change: number | null, observedAt?: string | null): boolean {
  if (!observedAt || !Number.isFinite(price) || price <= 0) return false;
  const observed = Date.parse(observedAt);
  const previous = quotes.get(symbol);
  if (!Number.isFinite(observed) || (previous && observed <= Date.parse(previous.observedAt))) return false;
  quotes.set(symbol, { price, change: change ?? 0, observedAt, revision: version + 1 });
  return true;
}

export function decodeRealtimeQuote(value: unknown) {
  if (typeof value !== 'object' || !value || Array.isArray(value)) return null;
  const { asset_id, price, change_24h_pct, observed_at, is_sample } = value as Record<string, unknown>;
  if (typeof asset_id !== 'string' || !asset_id || is_sample !== false ||
      typeof price !== 'number' || !Number.isFinite(price) || price <= 0 ||
      typeof observed_at !== 'string' || !Number.isFinite(Date.parse(observed_at)) ||
      (change_24h_pct !== null && (typeof change_24h_pct !== 'number' || !Number.isFinite(change_24h_pct)))) return null;
  return { assetId: asset_id, price, change: change_24h_pct, observedAt: observed_at };
}

export function applyStored(symbol: string, price: number, change: number | null, observedAt?: string | null) {
  if (storeQuote(symbol, price, change, observedAt)) notify();
}

export function liveQuote(symbol: string): Quote | undefined {
  return quotes.get(symbol);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Call in any screen that shows prices, so it re-renders as Supabase Realtime updates arrive.
export function useLive(): number {
  return useSyncExternalStore(subscribe, () => version);
}
