import type { Json } from './database.generated';

function object(value: Json | undefined) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

export function formatAccountExport(value: Json, accountId: string): string {
  const data = object(value);
  if (!data || (data.profile !== null && object(data.profile)?.id !== accountId) || !object(data.account)
      || typeof data.exported_at !== 'string' || !Number.isFinite(Date.parse(data.exported_at))
      || !['markets', 'platforms', 'watchlist', 'notification_settings', 'journal', 'notifications']
        .every(key => Array.isArray(data[key]))) throw new Error('export_unavailable');
  return JSON.stringify(data, null, 2);
}
