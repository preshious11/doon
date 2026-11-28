import { getLessonRow, getLessons, getMarketNews, getNewsRow, getSignals } from '@/data/catalogue';
import { store } from '@/data/store';
import type { Lesson, NewsItem } from '@/data/types';
import type { LessonArticleBody, NewsArticleBody } from '@/data/article-types';

const assetSymbol = (id: string) => store.get().assets.find((asset) => asset.id === id)?.symbol;

export function getNewsArticle(id: string): { item: NewsItem; body: NewsArticleBody } | undefined {
  const row = getNewsRow(id);
  const item = getMarketNews().find((entry) => entry.id === id);
  if (!row || !item) return undefined;
  const assetId = row.news_article_assets[0]?.asset_id;
  const signal = assetId ? getSignals().find((entry) => entry.pair === assetSymbol(assetId)) : undefined;
  return {
    item,
    body: {
      id,
      paragraphs: row.paragraphs,
      sourceUrl: row.url,
      relatedSignal: signal
        ? {
            id: signal.id,
            pair: signal.pair,
            side: signal.side,
            timeframe: signal.timeframe ?? '1H',
            price: signal.isCrypto ? (signal.price ?? '—') : (signal.sinceEntryLabel ?? signal.statusLabel ?? 'Active'),
            changeLabel: signal.sinceEntryLabel ?? (signal.asOf ? `as of ${signal.asOf}` : (signal.statusLabel ?? 'Active')),
            changeTone: signal.resultTone ?? 'neutral',
          }
        : undefined,
    },
  };
}

export function getLessonArticle(id: string): { lesson: Lesson; body: LessonArticleBody; next?: Lesson } | undefined {
  const lessons = getLessons();
  const index = lessons.findIndex((entry) => entry.id === id);
  const row = getLessonRow(id);
  if (index < 0 || !row) return undefined;
  return { lesson: lessons[index], body: { id, sections: row.sections, summary: row.body, sourceUrl: row.url }, next: lessons[index + 1] };
}
