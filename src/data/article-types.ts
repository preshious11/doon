export type RelatedSignal = {
  id: string;
  pair: string;
  side: 'buy' | 'sell';
  timeframe: string;
  price: string;
  changeLabel: string;
  /** Colour of changeLabel: the trade result, never the price direction. */
  changeTone: 'positive' | 'negative' | 'neutral';
};

export type NewsArticleBody = {
  id: string;
  paragraphs: string[];
  sourceUrl: string;
  relatedSignal?: RelatedSignal;
};

export type LessonSection = {
  heading: string;
  body: string;
};

export type LessonArticleBody = {
  id: string;
  sections: LessonSection[];
  summary: string;
  sourceUrl: string | null;
};
