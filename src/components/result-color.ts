import type { ResultTone } from '@/data/trade-result';

// Text colour for a trade result: green in profit, red in loss, grey when flat or unknown. Never taken from the price direction.
export function resultColor(tone: ResultTone | undefined): 'positive' | 'negative' | 'textTertiary' {
  return tone === 'positive' ? 'positive' : tone === 'negative' ? 'negative' : 'textTertiary';
}
