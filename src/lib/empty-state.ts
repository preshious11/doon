// Which empty state the Signals and Home screens show, so the words match the reason there is nothing to show.
import type { MarketKind } from '@/data/types';

export type EmptyReason =
  | { kind: 'closed'; market: Exclude<MarketKind, 'crypto'> | 'several' }
  | { kind: 'market'; market: MarketKind }
  | { kind: 'default' };

/**
 * selected: the market pill that is chosen ('all' when none is), followed: the markets the person picked in setup.
 * - A chosen market that is closed says it is closed.
 * - A chosen market that is open but has no signals says there are no signals for that market.
 * - With "all", if every followed market is closed, it says the markets are closed; otherwise the normal empty state.
 */
export function emptyReason(selected: MarketKind | 'all', followed: readonly MarketKind[], marketOpen: (kind: MarketKind) => boolean | undefined): EmptyReason {
  if (selected !== 'all') {
    if (selected !== 'crypto' && marketOpen(selected) === false) return { kind: 'closed', market: selected };
    return { kind: 'market', market: selected };
  }
  if (followed.length > 0 && followed.every((kind) => marketOpen(kind) === false)) {
    const closed = followed.filter((kind) => kind !== 'crypto');
    return { kind: 'closed', market: closed.length === 1 ? closed[0] : 'several' };
  }
  return { kind: 'default' };
}

/** The "show all markets" action is only useful when the person has more than one market and the chosen one is not already "all". */
export function canShowAll(selected: MarketKind | 'all', followed: readonly MarketKind[]): boolean {
  return selected !== 'all' && followed.length > 1;
}

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** The title and body for a reason, or null when the screen should keep its normal empty state. */
export function emptyWording(reason: EmptyReason, t: Translate): { title: string; body: string } | null {
  if (reason.kind === 'closed') return { title: t(`closed.title.${reason.market}`), body: t('closed.body') };
  if (reason.kind === 'market') return { title: t('signals.empty.market.title', { market: t(`market.noun.${reason.market}`) }), body: t('signals.empty.market.body') };
  return null;
}
