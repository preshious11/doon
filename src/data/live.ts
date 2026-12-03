import { useSyncExternalStore } from 'react';

import type { AssetRow } from './store';

// Cached prices from Supabase (`latest_prices` + Realtime). The app never calls external market APIs directly.

type Quote = { price: number; change: number };

const quotes = new Map<string, Quote>();
const listeners = new Set<() => void>();
let version = 0;

function notify() {
  version += 1;
  listeners.forEach((listener) => listener());
}

export function startLive(list: AssetRow[]) {
  quotes.clear();
  storedAt.clear();
  list.forEach((asset) => {
    if (asset.latest_prices && asset.latest_prices.price > 0) {
      quotes.set(asset.symbol, {
        price: Number(asset.latest_prices.price),
        change: Number(asset.latest_prices.change_24h_pct ?? 0),
      });
      const fetched = asset.latest_prices.fetched_at ? new Date(asset.latest_prices.fetched_at).getTime() : 0;
      storedAt.set(asset.symbol, Number.isFinite(fetched) ? fetched : 0);
    }
  });
  notify();
}

export function stopLive() {
  quotes.clear();
  storedAt.clear();
}

// Tells screens the catalogue changed (a new signal, price, or headline arrived), so they redraw.
export function touch() {
  notify();
}

const storedAt = new Map<string, number>();

// When a stored price last arrived in this session, so the asset page can say how fresh it is.
export const storedAtOf = (symbol: string) => storedAt.get(symbol);

export function applyStored(symbol: string, price: number, change: number | null, observedAt?: string | null) {
  const observed = observedAt ? new Date(observedAt).getTime() : Date.now();
  storedAt.set(symbol, Number.isFinite(observed) ? observed : Date.now());
  if (price > 0) {
    quotes.set(symbol, { price, change: change ?? quotes.get(symbol)?.change ?? 0 });
    notify();
  }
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
