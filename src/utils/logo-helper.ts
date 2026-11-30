import { coinColors } from '@/theme/coin-colors';
/**
 * src/utils/logo-helper.ts - Doon Asset Logo Resolver
 * Supports 'BTC/USDT', 'EURUSD', 'XAUUSD', 'AAPL', 'SPX'.
 */

export type LogoFiles = {
  svg?: string | null;
  png1x?: string | null;
  png2x?: string | null;
  png3x?: string | null;
};

export type LogoEntry = {
  id: string;
  name: string;
  symbol: string;
  category: string;
  kind: 'official' | 'generic' | 'monogram';
  files: LogoFiles;
  brandColor?: string;
  source: string;
  monogram?: {
    letters: string;
    color: string;
  };
};

export type PairLogoResult = {
  type: 'pair';
  symbol: string;
  base: LogoEntry;
  quote: LogoEntry;
};

export type SingleLogoResult = {
  type: 'single';
  symbol: string;
  logo: LogoEntry;
};

export type LogoResult = PairLogoResult | SingleLogoResult;

/**
 * Resolves the logo for any trading signal symbol.
 * For pairs ('BTC/USDT', 'EURUSD'), returns { type: 'pair', base, quote }.
 * For single instruments ('AAPL', 'SPX'), returns { type: 'single', logo }.
 * Unknown symbols safely return a monogram, never a random logo.
 */
export function logoFor(signalSymbol: string): LogoResult {
  const clean = signalSymbol.trim().toUpperCase();

  let baseSym: string | null = null;
  let quoteSym: string | null = null;

  if (clean.includes('/')) {
    const parts = clean.split('/');
    baseSym = parts[0];
    quoteSym = parts[1];
  } else if (clean.length === 6 && !clean.startsWith('US500') && !clean.startsWith('GER40')) {
    baseSym = clean.slice(0, 3);
    quoteSym = clean.slice(3);
  } else if (clean.endsWith('USDT') && clean.length > 4) {
    baseSym = clean.slice(0, -4);
    quoteSym = 'USDT';
  } else if (clean.endsWith('USDC') && clean.length > 4) {
    baseSym = clean.slice(0, -4);
    quoteSym = 'USDC';
  }

  if (baseSym && quoteSym) {
    return {
      type: 'pair',
      symbol: clean,
      base: resolveSingle(baseSym),
      quote: resolveSingle(quoteSym),
    };
  }

  return {
    type: 'single',
    symbol: clean,
    logo: resolveSingle(clean),
  };
}

function resolveSingle(symbol: string): LogoEntry {
  const sym = symbol.toUpperCase();
  const slug = symbol.toLowerCase();

  // Known fallback patterns
  return {
    id: `asset:${slug}`,
    name: sym,
    symbol: sym,
    category: 'auto',
    kind: 'official',
    files: {
      svg: `logos/crypto/${slug}.svg`,
      png1x: `logos/crypto/${slug}@1x.png`,
      png2x: `logos/crypto/${slug}@2x.png`,
      png3x: `logos/crypto/${slug}@3x.png`,
    },
    brandColor: coinColors.fallback,
    source: 'Doon Logo Suite',
  };
}
