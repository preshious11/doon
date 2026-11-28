import type { Direction } from '@/data/types';

export type Side = 'buy' | 'sell';

// Buy and Sell are shown the same way everywhere: a neutral label with a small arrow. Green and red are kept for profit and loss.
export function sideLabel(side: Side): { word: string; direction: Direction } {
  return side === 'buy' ? { word: 'Buy', direction: 'up' } : { word: 'Sell', direction: 'down' };
}
