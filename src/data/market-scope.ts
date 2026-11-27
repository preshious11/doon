import type { MarketKind } from './types';

// An omitted scope is global (search and explicitly opened asset details).
// An empty selection must never fall back to every market.
export function includesMarket(markets: readonly MarketKind[] | undefined, market: MarketKind): boolean {
  return markets === undefined || markets.includes(market);
}

export function contentMarkets(text: string): MarketKind[] {
  const markets: MarketKind[] = [];
  if (/\b(crypto\w*|bitcoin|ethereum|blockchain|defi|nft|binance|coindesk|cointelegraph)\b/i.test(text)) markets.push('crypto');
  if (/\b(forex|fx|currenc\w*|babypips|pipsology)\b/i.test(text)) markets.push('forex');
  if (/\b(stock\w*|equit\w*|shares|earnings)\b/i.test(text)) markets.push('stocks');
  if (/\b(indices|index|nasdaq|s&p|dow jones)\b/i.test(text)) markets.push('indices');
  if (/\b(commodit\w*|gold|silver|crude|oil|natural gas|copper)\b/i.test(text)) markets.push('commodities');
  return markets;
}

export function includesContent(markets: readonly MarketKind[] | undefined, content: readonly MarketKind[]): boolean {
  if (markets === undefined) return true;
  if (markets.length === 0) return false;
  // General trading education and market-wide news apply to every selected market.
  return content.length === 0 || content.some((market) => markets.includes(market));
}
