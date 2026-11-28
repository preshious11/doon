// Only crypto prices and daily percentage moves are shown. For forex, stocks, commodities and indices the data provider's terms do not
// allow showing its prices to users, so no absolute price and no daily percentage appears for them anywhere. If unsure, hide.
// A signal's own levels (entry, stop, targets) are the app's own numbers and are always shown.
export function showsMarketPrice(assetClass: string | null | undefined): boolean {
  return assetClass === 'crypto';
}

// A market alert that states a price move in percent for something that is not crypto is hidden for the same reason.
export function alertStatesNonCryptoMove(alert: { asset_class?: string | null; headline?: string | null; body?: string | null }): boolean {
  if (!alert.asset_class || alert.asset_class === 'crypto') return false;
  return /\d+(?:\.\d+)?\s?%/.test(`${alert.headline ?? ''} ${alert.body ?? ''}`);
}
