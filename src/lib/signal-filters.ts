// Filters on the Signals list: which timeframes, and the smallest reward-to-risk. The market pills stay as they are and apply first.
export type SignalFilters = { timeframes: string[]; minRewardToRisk: number };

export const DEFAULT_FILTERS: SignalFilters = { timeframes: [], minRewardToRisk: 0 };
export const REWARD_TO_RISK_OPTIONS = [0, 1.5, 2, 3] as const;

type FilterableSignal = { timeframe?: string; numbers?: { entry: number; sl: number; tp1: number; tp2: number | null } };

/** Reward to risk at the second target (the figure the signal screen shows), or the first when there is no second. */
export function rewardToRisk(numbers: NonNullable<FilterableSignal['numbers']>): number | null {
  const risk = Math.abs(numbers.entry - numbers.sl);
  if (risk === 0) return null;
  return Math.abs((numbers.tp2 ?? numbers.tp1) - numbers.entry) / risk;
}

export function matchesFilters(signal: FilterableSignal, filters: SignalFilters): boolean {
  if (filters.timeframes.length > 0 && !(signal.timeframe && filters.timeframes.includes(signal.timeframe))) return false;
  if (filters.minRewardToRisk > 0) {
    const ratio = signal.numbers ? rewardToRisk(signal.numbers) : null;
    // A signal whose ratio cannot be worked out is not claimed to meet a minimum.
    if (ratio === null || ratio + 1e-9 < filters.minRewardToRisk) return false;
  }
  return true;
}

export function applyFilters<T extends FilterableSignal>(signals: readonly T[], filters: SignalFilters): T[] {
  return signals.filter((signal) => matchesFilters(signal, filters));
}

export const filtersActive = (filters: SignalFilters) => filters.timeframes.length > 0 || filters.minRewardToRisk > 0;

export function toggleTimeframe(filters: SignalFilters, timeframe: string): SignalFilters {
  const has = filters.timeframes.includes(timeframe);
  return { ...filters, timeframes: has ? filters.timeframes.filter((t) => t !== timeframe) : [...filters.timeframes, timeframe] };
}

/** What was saved on the phone, checked before use: anything unexpected falls back to no filter. */
export function sanitizeFilters(saved: unknown, knownTimeframes: readonly string[]): SignalFilters {
  const input = (saved ?? {}) as Partial<SignalFilters>;
  const timeframes = Array.isArray(input.timeframes) ? input.timeframes.filter((t) => typeof t === 'string' && knownTimeframes.includes(t)) : [];
  const min = (REWARD_TO_RISK_OPTIONS as readonly number[]).includes(input.minRewardToRisk as number) ? (input.minRewardToRisk as number) : 0;
  return { timeframes, minRewardToRisk: min };
}
