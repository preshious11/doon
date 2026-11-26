import type { ImageSource } from 'expo-image';

export type HelpTopic = { id: string; label: string; icon: ImageSource | number };

export type HelpSection = { heading: string; body: string };
export type HelpArticle = { id: string; title: string; meta: string; sections: readonly HelpSection[] };

export const helpTopics: readonly HelpTopic[] = [
  { id: 'getting-started', label: 'Getting started', icon: require('@/assets/icons/help-getting-started.svg') },
  { id: 'how-signals-work', label: 'How signals work', icon: require('@/assets/icons/help-how-signals-work.svg') },
  { id: 'reading-stats', label: 'Reading your stats', icon: require('@/assets/icons/help-reading-stats.svg') },
  { id: 'trading-platforms', label: 'Trading platforms', icon: require('@/assets/icons/help-trading-platforms.svg') },
];

const helpArticles: readonly HelpArticle[] = [
  {
    id: 'getting-started',
    title: 'Getting started',
    meta: 'Help · 3 min read',
    sections: [
      {
        heading: 'What Doon does',
        body: 'Doon sends vetted signals for crypto, forex, stocks and commodities. Each one says what to buy or sell, where to enter and where to exit.',
      },
      {
        heading: '1. Pick your markets',
        body: 'Choose your markets and trading level in Profile. Signals are matched to what you pick.',
      },
      {
        heading: '2. Follow assets',
        body: 'Tap the star on a signal or add an asset to your Watchlist. You get a notification when a new signal arrives for it.',
      },
      {
        heading: '3. Act on your own',
        body: 'Open a signal to see the chart and levels, then trade on your platform. Doon never places trades for you.',
      },
    ],
  },
  {
    id: 'how-signals-work',
    title: 'How signals work',
    meta: 'Help · 4 min read',
    sections: [
      {
        heading: 'What a signal is',
        body: 'A signal is a trade idea from the Doon team: the asset, the direction, an entry, a stop loss and take-profit levels.',
      },
      {
        heading: 'Entry, stop and targets',
        body: 'Entry is the price to trade at. Stop loss is where the idea is wrong. TP1 and TP2 are where to take profit.',
      },
      {
        heading: 'Risk and reward',
        body: 'Reward is shown in R. 1R is the amount you risk, so a signal marked 2.0R targets twice what you risk.',
      },
      {
        heading: 'Active and closed',
        body: 'Active signals can still be traded. Closed signals show the final result and can no longer be traded.',
      },
    ],
  },
  {
    id: 'reading-stats',
    title: 'Reading your stats',
    meta: 'Help · 3 min read',
    sections: [
      {
        heading: 'Win rate',
        body: 'The share of closed signals that hit a take profit in the period you choose, such as 30D.',
      },
      {
        heading: 'Results in R',
        body: 'Every signal is scored in R, so wins and losses can be compared whatever the asset.',
      },
      {
        heading: 'Won and Lost',
        body: 'Use the filters to see only won or lost signals, or narrow by asset. Sort by date or by result.',
      },
      {
        heading: 'Open a result',
        body: 'Tap any closed signal to see its chart, its levels and the final result.',
      },
    ],
  },
  {
    id: 'trading-platforms',
    title: 'Trading platforms',
    meta: 'Help · 2 min read',
    sections: [
      {
        heading: 'What they are',
        body: 'Trading platforms are the exchanges and brokers where you place trades. Doon links out to them.',
      },
      {
        heading: 'Choose yours',
        body: 'Pick the platforms you use in Profile. Your first choice becomes the main Trade button on a signal.',
      },
      {
        heading: 'More platforms',
        body: 'The More button on a signal lists your other platforms, so you can trade where you prefer.',
      },
      {
        heading: 'Your accounts',
        body: 'Doon cannot see or access your accounts there. Their terms and fees apply.',
      },
    ],
  },
];

export function getHelpArticle(id: string): HelpArticle | undefined {
  return helpArticles.find((article) => article.id === id);
}

export type FeedbackCategory = { id: string; label: string };

export const feedbackCategories: readonly FeedbackCategory[] = [
  { id: 'idea', label: 'Idea' },
  { id: 'problem', label: 'Problem' },
  { id: 'signal-quality', label: 'Signal quality' },
  { id: 'other', label: 'Other' },
];

export const feedbackMaxLength = 500;

export const feedbackCopy = {
  title: 'Send feedback',
  categoryHeading: 'What is this about?',
  messageHeading: 'Your message',
  placeholder: 'Tell us what to improve, or report a problem',
  note: 'We read every message. We may email you if we need more detail.',
  submit: 'Send feedback',
} as const;

export const contactCopy = {
  title: 'Contact support',
  cardLabel: 'Email us',
  email: 'support@doon.app',
  reply: 'We usually reply within 1 business day.',
  includeHeading: 'Include in your email',
  includeItems: [
    'The screen you were on',
    'What you expected to happen',
    'What happened instead',
    'A screenshot, if you can',
  ],
  submit: 'Email support',
  note: 'Doon support cannot access or manage your trading accounts.',
} as const;
