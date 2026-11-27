import { contentMarkets, includesContent } from '@/data/market-scope';
import type { MarketKind } from '@/data/types';
import { ago, classOf, newsMatchesMarkets } from '@/data/catalogue';
import { isNotificationUnread } from '@/data/notification-read-store';
import type { NotificationGroup, NotificationItem, NotificationKind } from '@/data/notification-types';
import { store } from '@/data/store';

function metaForEvent(
  kind: string,
  symbol: string,
  direction: 'buy' | 'sell',
): { uiKind: NotificationKind; categoryLabel: string; title: string; detail: string } | null {
  const side = direction === 'buy' ? 'Buy' : 'Sell';
  const signalKind: NotificationKind = direction === 'buy' ? 'buy_signal' : 'sell_signal';
  const title = `${symbol} · ${side}`;
  switch (kind) {
    case 'published':
      return { uiKind: signalKind, categoryLabel: 'New signal', title, detail: 'Signal published and waiting for entry.' };
    case 'entry_reached':
      return { uiKind: signalKind, categoryLabel: 'Entry', title, detail: 'Price reached the signal entry level.' };
    case 'tp1_hit':
      return { uiKind: 'target', categoryLabel: 'TP1 hit', title, detail: 'Consider moving your stop to entry.' };
    case 'tp2_hit':
      return { uiKind: 'target', categoryLabel: 'TP2 hit', title, detail: 'Second target reached.' };
    case 'tp3_hit':
      return { uiKind: 'target', categoryLabel: 'TP3 hit', title, detail: 'All targets reached.' };
    case 'stopped':
      return { uiKind: 'stopped', categoryLabel: 'Stopped', title, detail: 'Signal closed at stop loss.' };
    case 'expired':
      return { uiKind: 'expired', categoryLabel: 'Expired', title, detail: 'Signal expired before hitting stop or final target.' };
    case 'manual_closed':
      return { uiKind: 'closed', categoryLabel: 'Closed', title, detail: 'Signal closed by reviewer.' };
    default:
      return null;
  }
}

// Built from real signal_events, market_alerts, and news_articles; never includes sample data.
export function getNotificationGroups(watchlist: string[] = [], userMarkets: readonly MarketKind[] = []): NotificationGroup[] {
  const markets = userMarkets;
  const { signals, signalEvents, assets, alerts, news } = store.get();
  const realSignals = new Map(signals.filter((s) => !s.is_sample && assets.some((a) => a.id === s.asset_id && markets.some((m) => classOf[m] === a.asset_class))).map((s) => [s.id, s]));
  const assetById = new Map(assets.map((a) => [a.id, a]));
  const watchSet = new Set(watchlist);
  const marketSet = new Set(userMarkets.map((market) => classOf[market]));
  const matchesUser = (asset?: { symbol: string; asset_class: string }) => {
    if (watchSet.size > 0) return asset ? watchSet.has(asset.symbol) : false;
    if (marketSet.size > 0) return asset ? [...marketSet].some((market) => market === asset.asset_class) : false;
    return true;
  };
  const items: NotificationItem[] = [];

  signalEvents.forEach((ev) => {
    const sig = realSignals.get(ev.signal_id);
    if (!sig) return;
    const asset = assetById.get(sig.asset_id);
    if (!asset || !matchesUser(asset)) return;
    const meta = metaForEvent(ev.kind, asset.symbol, sig.direction);
    if (!meta) return;
    const at = new Date(ev.occurred_at).getTime();
    const id = `ev-${ev.id}`;
    items.push({
      id,
      kind: meta.uiKind,
      categoryLabel: meta.categoryLabel,
      title: meta.title,
      detail: meta.detail,
      timeLabel: ago(ev.occurred_at).replace(' ago', ''),
      at,
      unread: isNotificationUnread(id, at),
      route: { pathname: '/signal/[id]', params: { id: sig.id } },
    });
  });

  alerts
    .filter((a) => !a.is_sample && !a.is_internal && includesContent(markets, a.asset_class ? (Object.keys(classOf) as MarketKind[]).filter((m) => classOf[m] === a.asset_class) : a.affected_classes?.length ? (Object.keys(classOf) as MarketKind[]).filter((m) => a.affected_classes?.includes(classOf[m])) : contentMarkets(a.headline)))
    .forEach((alert) => {
      const at = new Date(alert.created_at).getTime();
      const id = `alert-${alert.id}`;
      const asset = alert.asset_id ? assetById.get(alert.asset_id) : undefined;
      items.push({
        id,
        kind: 'alert',
        categoryLabel: 'Market alert',
        title: alert.headline,
        detail: alert.body ?? 'Tap to view asset details.',
        timeLabel: ago(alert.created_at).replace(' ago', ''),
        at,
        unread: isNotificationUnread(id, at),
        route: alert.signal_id
          ? { pathname: '/signal/[id]', params: { id: alert.signal_id } }
          : asset
            ? { pathname: '/asset/[symbol]', params: { symbol: asset.symbol } }
            : { pathname: '/(tabs)/explore' },
      });
    });

  news
    .filter((article) => !article.is_sample && newsMatchesMarkets(article, markets))
    .slice(0, 10)
    .forEach((article) => {
      const at = new Date(article.published_at).getTime();
      const id = `news-${article.id}`;
      items.push({
        id,
        kind: 'news',
        categoryLabel: 'News',
        title: article.title,
        detail: article.source_name ?? 'Market news',
        timeLabel: ago(article.published_at).replace(' ago', ''),
        at,
        unread: isNotificationUnread(id, at),
        route: { pathname: '/news/[id]', params: { id: article.id } },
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
    .forEach((item) => {
      groups[item.at >= today ? 0 : 1].items.push(item);
    });
  return groups.filter((group) => group.items.length > 0);
}
