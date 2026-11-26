import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import type { AssetRow } from './store';

// Live prices. Only crypto streams to the app, from Binance's public market-data feed. Prices for other markets are
// calculation data held on the server and are not displayed as live prices.

type Quote = { price: number; change: number };

const FLUSH_MS = 1000;
const RECONNECT_MS = 3000;
const STREAM_URL = 'wss://data-stream.binance.vision/stream?streams=';

const quotes = new Map<string, Quote>();
const listeners = new Set<() => void>();
let version = 0;
let dirty = false;

let assets: AssetRow[] = [];
let socket: WebSocket | null = null;
let reconnect: ReturnType<typeof setTimeout> | null = null;
let flush: ReturnType<typeof setInterval> | null = null;
let appStateSub: { remove: () => void } | null = null;
let running = false;

function set(symbol: string, quote: Quote) {
  quotes.set(symbol, quote);
  dirty = true;
}

function openSocket() {
  const crypto = assets.filter((asset) => asset.quote_provider === 'binance' && asset.quote_symbol);
  if (!running || crypto.length === 0) return;
  const bySymbol = new Map(crypto.map((asset) => [asset.quote_symbol as string, asset.symbol]));
  const streams = [...bySymbol.keys()].map((key) => `${key}@miniTicker`).join('/');
  const ws = new WebSocket(STREAM_URL + streams);
  socket = ws;
  ws.onmessage = (event) => {
    try {
      const { data } = JSON.parse(String(event.data));
      const symbol = bySymbol.get(String(data.s).toLowerCase());
      const last = Number(data.c);
      const open = Number(data.o);
      if (symbol && last > 0) set(symbol, { price: last, change: open > 0 ? ((last - open) / open) * 100 : 0 });
    } catch {
      // A malformed frame is skipped; the next one carries the latest price anyway.
    }
  };
  ws.onclose = () => {
    if (socket === ws) socket = null;
    if (running) reconnect = setTimeout(openSocket, RECONNECT_MS);
  };
  ws.onerror = () => ws.close();
}

function begin() {
  if (running) return;
  running = true;
  openSocket();
  flush = setInterval(() => {
    if (!dirty) return;
    dirty = false;
    version += 1;
    listeners.forEach((listener) => listener());
  }, FLUSH_MS);
}

function end() {
  running = false;
  if (reconnect) clearTimeout(reconnect);
  if (flush) clearInterval(flush);
  reconnect = flush = null;
  socket?.close();
  socket = null;
}

export function startLive(list: AssetRow[]) {
  assets = list;
  end();
  begin();
  appStateSub?.remove();
  // No point streaming while the app is in the background.
  appStateSub = AppState.addEventListener('change', (state) => (state === 'active' ? begin() : end()));
}

export function stopLive() {
  end();
  appStateSub?.remove();
  appStateSub = null;
  quotes.clear();
  assets = [];
}

// Tells screens the catalogue changed (a new signal or headline arrived), so they redraw.
export function touch() {
  version += 1;
  listeners.forEach((listener) => listener());
}

// A price the server stored (Twelve Data job). Streams are newer than this when both exist.
const storedAt = new Map<string, number>();

// When a stored price last arrived in this session, so the asset page can say how fresh it is.
export const storedAtOf = (symbol: string) => storedAt.get(symbol);

export function applyStored(symbol: string, price: number, change: number | null) {
  storedAt.set(symbol, Date.now());
  if (price > 0) set(symbol, { price, change: change ?? quotes.get(symbol)?.change ?? 0 });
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

// Call in any screen that shows prices, so it re-renders as they move (at most once a second).
export function useLive(): number {
  return useSyncExternalStore(subscribe, () => version);
}
