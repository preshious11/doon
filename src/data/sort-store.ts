import { useSyncExternalStore } from 'react';

import type { MarketKind } from '@/data/types';
import { readDevice, writeDevice } from '@/lib/device-store';
import { DEFAULT_FILTERS, sanitizeFilters, type SignalFilters } from '@/lib/signal-filters';

type Store<T> = {
  get: () => T;
  set: (value: T) => void;
  subscribe: (listener: () => void) => () => void;
};

function createStore<T>(initial: T): Store<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      value = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

export type StatsSort = 'newest' | 'oldest' | 'best' | 'worst';
export type SignalsSort = 'newest' | 'oldest' | 'closest' | 'biggest';
export type ChartInterval = '1m' | '3m' | '5m' | '15m' | '30m' | '45m' | '1H' | '2H' | '3H' | '4H' | '1D' | '1W' | '1M';
export type StatsAsset = 'all' | Exclude<MarketKind, 'indices'>;

const statsSort = createStore<StatsSort>('newest');
const statsAsset = createStore<StatsAsset>('all');
const signalsSort = createStore<SignalsSort>('newest');
const watchOrder = createStore<readonly string[]>([]);
const chartInterval = createStore<ChartInterval>('1H');

export const useStatsSort = () => [useStore(statsSort), statsSort.set] as const;
export const useStatsAsset = () => [useStore(statsAsset), statsAsset.set] as const;
export const useSignalsSort = () => [useStore(signalsSort), signalsSort.set] as const;
export const useChartInterval = () => [useStore(chartInterval), chartInterval.set] as const;
export function resetWatchOrder() { watchOrder.set([]); }
export const useWatchOrder = () => [useStore(watchOrder), watchOrder.set] as const;

// The market pill chosen on the Signals screen. It lives here so the sort and filter sheet can count the signals that match it.
const signalsMarket = createStore<'all' | MarketKind>('all');
export const useSignalsMarket = () => [useStore(signalsMarket), signalsMarket.set] as const;

// The filters on the Signals list. They are remembered on this phone only.
const signalsFilters = createStore<SignalFilters>(DEFAULT_FILTERS);
let filtersLoaded = false;
const KNOWN_TIMEFRAMES = ['15m', '15M', '1H', '4H', '1D'];

export function setSignalsFilters(next: SignalFilters) {
  signalsFilters.set(next);
  writeDevice('signal-filters', next);
}

/** Reads the saved filters once, when the Signals screen first opens. */
function loadSignalsFilters() {
  if (filtersLoaded) return;
  filtersLoaded = true;
  readDevice<unknown>('signal-filters', DEFAULT_FILTERS).then((saved) => signalsFilters.set(sanitizeFilters(saved, KNOWN_TIMEFRAMES)));
}

export function useSignalsFilters() {
  loadSignalsFilters();
  return [useStore(signalsFilters), setSignalsFilters] as const;
}
