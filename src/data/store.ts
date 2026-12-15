import { isCurrent, type AccountScope } from '@/state/account-scope';
import { ruleLessonRows, type RuleLessonRow } from '@/lib/rule-lessons';
import { supabase } from '@/lib/supabase';

export type AssetRow = {
  id: string;
  symbol: string;
  name: string;
  asset_class: 'crypto' | 'forex' | 'stock' | 'index' | 'commodity';
  icon_url: string | null;
  price_decimals: number;
  shows_currency_symbol: boolean;
  currency_symbol: string | null;
  tv_symbol: string | null;
  featured_rank: number | null;
  quote_provider: 'binance' | 'twelvedata' | 'gate' | null;
  quote_symbol: string | null;
  quote_delay_minutes: number;
  kind: 'spot' | 'proxy';
  proxy_of: string | null;
  market_open?: boolean;
  data_unavailable?: boolean;
  latest_prices: { price: number; change_24h_pct: number | null; is_sample: boolean; fetched_at: string | null; observed_at: string | null } | null;
};

type MarketDataState = { asset_id: string; market_open: boolean; data_unavailable: boolean };

export type PlatformRow = {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  url: string | null;
  app_url: string | null;
  markets: AssetRow['asset_class'][];
};

export type SignalRow = {
  id: string;
  asset_id: string;
  direction: 'buy' | 'sell';
  timeframe: '15m' | '1h' | '4h' | '1d';
  entry_price: number;
  stop_loss: number;
  tp1: number;
  tp2: number | null;
  tp3: number | null;
  status: 'active' | 'tp1_hit' | 'tp2_hit' | 'tp3_hit' | 'stopped' | 'expired' | 'cancelled';
  reason: string | null;
  reason_beginner: string | null;
  /** Written once when the signal closed (empty when it could not be written safely). */
  close_text?: string | null;
  close_text_status?: string | null;
  facts?: unknown;
  rule?: string | null;
  explanation_status?: 'none' | 'pending' | 'ready' | 'gave_up' | null;
  explanation_text?: string | null;
  published_at: string;
  closed_at: string | null;
  result_r: number | null;
  result_pct?: number | null;
  highest_tp?: number;
  market_data_pending_reason?: string | null;
  /** Set when price reached the entry. A signal without it is still waiting and has no result yet. */
  entry_reached_at?: string | null;
  is_sample: boolean;
};

export type SignalEventRow = {
  id: string;
  signal_id: string;
  kind: 'published' | 'entry_reached' | 'tp1_hit' | 'tp2_hit' | 'tp3_hit' | 'stopped' | 'expired' | 'cancelled' | 'manual_closed';
  price: number | null;
  occurred_at: string;
  note: string | null;
};

export type AppFlagRow = { key: string; value: string };

export type SignalMarkRow = { signal_id: string; price: number; candle_open_time: string; observed_at: string | null };

export type SignalStatRow = {
  period: '7d' | '30d' | 'all';
  asset_class: string;
  symbol: string;
  closed_count: number;
  wins: number;
  losses: number;
  expired_count: number;
  win_rate: number | null;
  net_r: number;
  avg_r: number | null;
};

export type NewsRow = {
  id: string;
  title: string;
  summary: string | null;
  url: string;
  category: string | null;
  source_name: string | null;
  paragraphs: string[];
  image_url: string | null;
  published_at: string;
  is_sample: boolean;
  news_article_assets: { asset_id: string }[];
};

export type AlertRow = {
  id: string;
  asset_id: string | null;
  asset_class: AssetRow['asset_class'] | null;
  kind?: string;
  severity?: string;
  headline: string;
  body: string | null;
  article_id?: string | null;
  signal_id?: string | null;
  affected_classes?: AssetRow['asset_class'][] | null;
  expires_at?: string | null;
  created_at: string;
  is_internal?: boolean;
  is_sample: boolean;
};

export type LessonRow = {
  id: string;
  title: string;
  level: string | null;
  reading_minutes: number | null;
  body: string;
  url: string | null;
  source_name: string | null;
  sections: { heading: string; body: string }[];
  cover_url: string | null;
  sort_order: number;
};

type Cache = {
  assets: AssetRow[];
  platforms: PlatformRow[];
  signals: SignalRow[];
  signalEvents: SignalEventRow[];
  marks: SignalMarkRow[];
  flags: AppFlagRow[];
  stats: SignalStatRow[];
  news: NewsRow[];
  alerts: AlertRow[];
  lessons: LessonRow[];
  levels: { id: string; label: string }[];
};

const empty: Cache = { assets: [], platforms: [], signals: [], signalEvents: [], marks: [], flags: [], stats: [], news: [], alerts: [], lessons: [], levels: [] };
let cache: Cache = empty;

export const store = {
  get: (): Cache => cache,
  clear: () => {
    cache = empty;
  },
};

function check<T>(label: string, result: { data: T[] | null; error: { message: string } | null }): T[] {
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  return result.data ?? [];
}

export async function loadCatalogue(account: AccountScope, allowed: () => boolean = () => true): Promise<void> {
  if (!account.userId || !isCurrent(account) || !allowed()) return;
  const [assets, platforms, openSignals, closedSignals, signalEvents, marks, flags, stats, news, alerts, lessons, levels, ruleLessons, marketState] = await Promise.all([
    supabase.from('assets').select('*, latest_prices(price, change_24h_pct, is_sample, fetched_at, observed_at)').eq('is_active', true).order('symbol'),
    supabase.from('platforms').select('id, name, slug, logo_url, url, app_url, markets').eq('is_active', true).order('sort_order').order('name'),
    // Open signals are always all loaded; closed ones are the latest thousand. (A single latest-200 list left older closed signals out of Statistics and made them "not found".)
    supabase.from('signals').select('id,asset_id,direction,timeframe,entry_price,stop_loss,tp1,tp2,tp3,status,reason,reason_beginner,close_text,close_text_status,facts,rule,explanation_status,explanation_text,published_at,closed_at,result_r,result_pct,highest_tp,entry_reached_at,is_sample,market_data_pending_reason').in('status', ['active', 'tp1_hit', 'tp2_hit']).order('published_at', { ascending: false }),
    supabase.from('signals').select('id,asset_id,direction,timeframe,entry_price,stop_loss,tp1,tp2,tp3,status,reason,reason_beginner,close_text,close_text_status,facts,rule,explanation_status,explanation_text,published_at,closed_at,result_r,result_pct,highest_tp,entry_reached_at,is_sample,market_data_pending_reason').not('status', 'in', '(active,tp1_hit,tp2_hit)').order('published_at', { ascending: false }).limit(1000),
    supabase.from('signal_events').select('id,signal_id,kind,price,occurred_at,note').order('occurred_at', { ascending: false }).limit(100),
    supabase.from('signal_marks').select('signal_id, price, candle_open_time, observed_at'),
    supabase.from('app_flags').select('key, value'),
    supabase.from('signal_stats').select('period,asset_class,symbol,closed_count,wins,losses,expired_count,win_rate,net_r,avg_r'),
    supabase.from('news_articles').select('id,title,summary,url,category,source_name,paragraphs,image_url,published_at,is_sample,news_article_assets(asset_id)').order('published_at', { ascending: false }).limit(80),
    supabase.from('market_alerts').select('id,asset_id,asset_class,kind,severity,headline,body,article_id,signal_id,affected_classes,expires_at,created_at,is_internal,is_sample').order('created_at', { ascending: false }).limit(5),
    supabase.from('lessons').select('id, title, level, reading_minutes, body, url, source_name, sections, cover_url, sort_order').order('sort_order'),
    supabase.from('experience_levels').select('id, label').order('sort_order'),
    supabase.from('rule_lessons_current').select('rule, title, body, reading_minutes'),
    supabase.rpc('market_data_state'),
  ]);
  if (!account.userId || !isCurrent(account) || !allowed()) return;
  const marketByAsset = new Map<string, MarketDataState>(((marketState.error ? [] : marketState.data ?? []) as MarketDataState[]).map(
    (item) => [item.asset_id, item],
  ));
  cache = {
    assets: (check('assets', assets) as unknown as AssetRow[]).map((asset) => {
      const state = marketByAsset.get(asset.id);
      return { ...asset, market_open: state?.market_open, data_unavailable: state?.data_unavailable };
    }),
    platforms: check('platforms', platforms) as unknown as PlatformRow[],
    signals: [...check('signals', openSignals), ...check('signals', closedSignals)].sort((a, b) => String(b.published_at).localeCompare(String(a.published_at))) as unknown as SignalRow[],
    signalEvents: check('signal_events', signalEvents) as unknown as SignalEventRow[],
    marks: check('signal_marks', marks) as unknown as SignalMarkRow[],
    flags: check('app_flags', flags) as unknown as AppFlagRow[],
    stats: check('signal_stats', stats) as unknown as SignalStatRow[],
    news: check('news', news) as unknown as NewsRow[],
    alerts: check('alerts', alerts) as unknown as AlertRow[],
    lessons: [...(check('lessons', lessons) as unknown as LessonRow[]), ...ruleLessonRows(check('rule_lessons', ruleLessons) as unknown as RuleLessonRow[])],
    levels: check('levels', levels),
  };
}
