import { useSyncExternalStore } from 'react';

import type { AssetRow } from './store';

// Cached prices from Supabase (`latest_prices` + Realtime). The app never calls external market APIs directly.

type Quote = { price: number; change: number; observedAt: string };

const quotes = new Map<string, Quote>();
const listeners = new Set<() => void>();
let version = 0;

function notify() {
  version += 1;
  listeners.forEach((listener) => listener());
}

export function startLive(list: AssetRow[]) {
  const initial = new Set(list.map((asset) => asset.symbol));
  for (const symbol of quotes.keys()) if (!initial.has(symbol)) quotes.delete(symbol);
  for (const asset of list) {
    const quote = asset.latest_prices;
    if (quote && !quote.is_sample) storeQuote(asset.symbol, Number(quote.price), quote.change_24h_pct, quote.observed_at);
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
  quotes.set(symbol, { price, change: change ?? 0, observedAt });
  return true;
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
