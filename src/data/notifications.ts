import { ago } from '@/data/catalogue';
import type { NotificationGroup, NotificationItem } from '@/data/notification-types';
import { store } from '@/data/store';

const DAY = 86400000;

function titleForEvent(kind: string, symbol: string): { title: string; detail: string; uiKind: NotificationItem['kind'] } | null {
  switch (kind) {
    case 'published':
      return { title: `New signal: ${symbol}`, detail: 'Signal published and waiting for entry.', uiKind: 'signal' };
    case 'entry_reached':
      return { title: `Entry reached: ${symbol}`, detail: 'Price touched the signal entry.', uiKind: 'signal' };
    case 'tp1_hit':
      return { title: `${symbol} hit TP1`, detail: 'Consider moving your stop to entry.', uiKind: 'result' };
    case 'tp2_hit':
      return { title: `${symbol} hit TP2`, detail: 'Second target reached.', uiKind: 'result' };
    case 'tp3_hit':
      return { title: `${symbol} hit TP3`, detail: 'All targets reached.', uiKind: 'result' };
    case 'stopped':
      return { title: `${symbol} stopped out`, detail: 'Signal closed at stop loss.', uiKind: 'stop' };
    case 'expired':
      return { title: `${symbol} expired`, detail: 'Signal expired without hitting stop or final target.', uiKind: 'stop' };
    case 'manual_closed':
      return { title: `${symbol} closed`, detail: 'Signal closed by reviewer.', uiKind: 'result' };
    default:
      return null;
  }
}

// Built from real signal_events and real market_alerts only; never includes sample data.
export function getNotificationGroups(): NotificationGroup[] {
  const { signals, signalEvents, assets, alerts } = store.get();
  const realSignals = new Map(signals.filter((s) => !s.is_sample).map((s) => [s.id, s]));
  const assetById = new Map(assets.map((a) => [a.id, a]));
  const items: { at: number; item: NotificationItem }[] = [];

  signalEvents.forEach((ev) => {
    const sig = realSignals.get(ev.signal_id);
    if (!sig) return;
    const asset = assetById.get(sig.asset_id);
    if (!asset) return;
    const meta = titleForEvent(ev.kind, asset.symbol);
    if (!meta) return;
    const at = new Date(ev.occurred_at).getTime();
    items.push({
      at,
      item: {
        id: `ev-${ev.id}`,
        kind: meta.uiKind,
        title: meta.title,
        detail: meta.detail,
        timeLabel: ago(ev.occurred_at).replace(' ago', ''),
        unread: Date.now() - at < DAY,
      },
    });
  });

  alerts
    .filter((a) => !a.is_sample)
    .forEach((alert) => {
      const at = new Date(alert.created_at).getTime();
      items.push({
        at,
        item: {
          id: `alert-${alert.id}`,
          kind: 'alert',
          title: 'Market alert',
          detail: alert.headline,
          timeLabel: ago(alert.created_at).replace(' ago', ''),
          unread: Date.now() - at < DAY,
        },
      });
    });

  if (items.length === 0) return [];

  const today = new Date().setHours(0, 0, 0, 0);
  const groups: NotificationGroup[] = [
    { label: 'Today', items: [] },
    { label: 'Earlier', items: [] },
  ];
  items
    .sort((a, b) => b.at - a.at)
    .forEach(({ at, item }) => {
      groups[at >= today ? 0 : 1].items.push(item);
    });
  return groups.filter((group) => group.items.length > 0);
}
