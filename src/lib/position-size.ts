// Position size from an account size, a risk percent and the signal's own entry and stop. It never rounds the risk up:
// every size is rounded down, so the real risk is at most what was asked for.
export type AssetKind = 'crypto' | 'forex' | 'stock' | 'index' | 'commodity';

export const DEFAULT_RISK_PERCENT = 1;
export const WARN_RISK_PERCENT = 3;
export const MAX_RISK_PERCENT = 10;
export const UNITS_PER_LOT = 100_000;

export type SizeInput = { account: number; riskPercent: number; entry: number; stop: number; kind: AssetKind };

export type SizeResult =
  | { ok: true; riskAmount: number; distance: number; units: number; lots?: number; highRisk: boolean }
  | { ok: false; reason: 'account' | 'risk' | 'riskCap' | 'distance' };

/** Rounds down to a multiple of `step`, ignoring floating point dust (so 10000.000000000002 stays 10000). */
function floorTo(value: number, step: number): number {
  return Math.floor(value / step + 1e-9) * step;
}

/** Whole shares for stocks and indices, whole units for forex, four significant figures for crypto and commodities. */
function roundUnits(units: number, kind: AssetKind): number {
  if (kind === 'stock' || kind === 'index' || kind === 'forex') return Math.floor(units + 1e-9);
  if (units <= 0) return 0;
  const step = 10 ** (Math.floor(Math.log10(units)) - 3);
  return Number(floorTo(units, step).toPrecision(12));
}

export function positionSize(input: SizeInput): SizeResult {
  const { account, riskPercent, entry, stop, kind } = input;
  if (!Number.isFinite(account) || account <= 0) return { ok: false, reason: 'account' };
  if (!Number.isFinite(riskPercent) || riskPercent <= 0) return { ok: false, reason: 'risk' };
  if (riskPercent > MAX_RISK_PERCENT) return { ok: false, reason: 'riskCap' };
  const distance = Math.abs(entry - stop);
  if (!Number.isFinite(distance) || distance === 0) return { ok: false, reason: 'distance' };

  const riskAmount = (account * riskPercent) / 100;
  const units = roundUnits(riskAmount / distance, kind);
  const result: SizeResult = { ok: true, riskAmount, distance, units, highRisk: riskPercent > WARN_RISK_PERCENT };
  if (kind === 'forex') result.lots = Number(floorTo(units / UNITS_PER_LOT, 0.01).toFixed(2));
  return result;
}

/** Reads what a person typed: "1,000", "1 000.50" and "2,5" all work; anything else is not a number. */
export function parseAmount(text: string): number {
  let s = text.trim().replace(/\s/g, '');
  if (s.includes('.') && s.includes(',')) s = s.replace(/,/g, '');
  else if (s.includes(',')) s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  return /^\d*\.?\d+$|^\d+\.$/.test(s) ? Number(s) : Number.NaN;
}
