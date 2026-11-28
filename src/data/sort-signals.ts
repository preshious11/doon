import type { SignalsSort, StatsSort } from '@/data/sort-store';
import type { ClosedSignal, Signal } from '@/data/types';

const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 1440;

function minutesAgo(label: string): number {
  const match = /(\d+)\s*(min|hr|day)/.exec(label);
  if (!match) {
    return 0;
  }
  const amount = Number(match[1]);
  if (match[2] === 'hr') {
    return amount * MINUTES_PER_HOUR;
  }
  if (match[2] === 'day') {
    return amount * MINUTES_PER_DAY;
  }
  return amount;
}

function percentMove(label: string): number {
  return Math.abs(Number.parseFloat(label.replace(/[^\d.+-]/g, '')) || 0);
}

function resultValue(label: string): number {
  return Number.parseFloat(label.replace('−', '-')) || 0;
}

export function sortSignals(signals: Signal[], order: SignalsSort): Signal[] {
  const copy = [...signals];
  switch (order) {
    case 'oldest':
      return copy.sort((a, b) => minutesAgo(b.postedAgo) - minutesAgo(a.postedAgo));
    case 'closest':
      // Only trades in profit are ranked by how close they are to the target; the rest follow.
      return copy.sort((a, b) => (b.progressTone === 'positive' ? b.progressPct : -1) - (a.progressTone === 'positive' ? a.progressPct : -1));
    case 'biggest':
      return copy.sort((a, b) => Math.abs(b.resultPct ?? 0) - Math.abs(a.resultPct ?? 0));
    default:
      return copy.sort((a, b) => minutesAgo(a.postedAgo) - minutesAgo(b.postedAgo));
  }
}

export function sortClosedSignals(items: ClosedSignal[], order: StatsSort): ClosedSignal[] {
  const copy = [...items];
  switch (order) {
    case 'oldest':
      return copy.sort((a, b) => b.ageDays - a.ageDays);
    case 'best':
      return copy.sort((a, b) => resultValue(b.resultLabel) - resultValue(a.resultLabel));
    case 'worst':
      return copy.sort((a, b) => resultValue(a.resultLabel) - resultValue(b.resultLabel));
    default:
      return copy.sort((a, b) => a.ageDays - b.ageDays);
  }
}
