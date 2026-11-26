export type LegalSection = { heading: string; body: string };

export type LegalDocument = { updated: string; sections: readonly LegalSection[] };

export const termsOfUse: LegalDocument = {
  updated: 'Last updated 24 November 2026',
  sections: [
    {
      heading: '1. What Doon is',
      body: 'Doon publishes vetted trading signals, market alerts, news and learning content. Doon does not place trades for you and cannot access your trading accounts.',
    },
    {
      heading: '2. Not financial advice',
      body: 'Signals are for information and education only. Trading carries risk and you can lose money. You are responsible for every decision you make.',
    },
    {
      heading: '3. Your account',
      body: 'You must give accurate details and keep your login safe. You can delete your account at any time from Profile.',
    },
    {
      heading: '4. Third-party platforms',
      body: 'Trade links open platforms we do not run. Their terms and fees apply, and Doon is not responsible for them.',
    },
  ],
};

export const privacyPolicy: LegalDocument = {
  updated: 'Last updated 24 November 2026',
  sections: [
    {
      heading: 'What we collect',
      body: 'Your email, trading level, chosen markets, platforms and watchlist, plus basic usage data that helps us improve the app.',
    },
    {
      heading: 'How we use it',
      body: 'To show you relevant signals, alerts and lessons, and to keep the app secure. We do not sell your personal data.',
    },
    {
      heading: 'Notifications',
      body: 'We only send alerts you have turned on. You can change them at any time in Profile > Notifications.',
    },
    {
      heading: 'Your choices',
      body: 'You can edit your details, export your data or delete your account whenever you like. Deleting removes your personal data from our systems.',
    },
  ],
};
