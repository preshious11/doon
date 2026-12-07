# Monthly cost model

Written 4 Dec 2026. These are estimates from the app's measured behaviour and from list prices I know; prices change, so check each provider's pricing page before you commit. Where I could not know a price it says so.

## What was measured on production

| Item | Measured |
|---|---|
| Database size | 157 MB (candles 76 MB) |
| Signals published | about 24 a day over the last 7 days |
| Catalogue loaded by the app on each open or refresh | about 1.3 MB of JSON before compression, 1 MB of it signals (all open ones plus the latest 1,000 closed) |
| Pipeline | one call every 5 minutes, about 8,600 a month |
| Gemini | 20 requests a day per model on the free tier; the 4 Dec log shows 52 requests, 22 refused for the rate limit |
| Push | Expo push service, no charge; 9 deliveries on record so far |

## Assumptions

- 30 percent of users open the app on a given day (DAU), and each opens or refreshes 4 times a day.
- The catalogue compresses about 4 to 1 in transit, so one load is about 0.3 MB.
- A user receives about 8 pushes a day on average (the load test uses 50 as the worst case).
- 2 emails per new user (sign-up confirmation, one reset in the first month) and growth of 20 percent of the base a month.
- Database growth is mostly candles; assume 100 MB a month more at today's market count.

## Estimate

| | 1,000 users | 10,000 users | 100,000 users |
|---|---|---|---|
| Supabase plan (Pro, required for backups) | 25 | 25 | 25 |
| Compute add-on (Micro is covered by the plan credit) | 0 to 15 | 15 to 60 (Small or Medium) | 110 or more (Large), and watch connection limits |
| Point-in-time recovery add-on (7 days) | 100 | 100 | 100 |
| Egress: about 11 GB, 108 GB, 1,080 GB a month against 250 GB included, then about 0.09 per GB | 0 | 0 | about 75 |
| Monthly active users: 100,000 included | 0 | 0 | 0 to 25 |
| Gemini paid tier for written texts (a few thousand tokens a signal, about 24 signals a day) | under 5 | under 5 | under 10 (more signals per user do not add calls: texts are written once per signal) |
| Expo push | 0 | 0 | 0 |
| Email through a custom sender (Resend free tier is 3,000 a month; Pro about 20 for 50,000; about 90 for 100,000) | 0 | 20 | 90 |
| Market data licences | **unknown, quote needed** | **unknown** | **unknown** |
| Crash reporting (own table) | 0 | 0 | 0 |
| **Total without data licences, in US dollars** | **about 125 to 145** | **about 160 to 210** | **about 400 to 450** |

## What decides the real bill

1. **Data licences.** Twelve Data (forex, stocks, commodities, indices), Binance and Gate (crypto), the news feeds and TradingView each have terms for public display and redistribution. Free tiers are for personal use. A paid commercial licence is likely, and it can cost more than everything above. I cannot price it; ask each provider for a written quote for a public mobile app.
2. **Egress at 100,000 users.** The catalogue is the heaviest download. Sending fewer signal columns in the list and loading closed signals on demand would cut it several times over. This is code work and is not done.
3. **Database load at 100,000 users.** The home, signals and stats queries read the same few tables for everyone. Row-level security policies and the statistics views are the first things to measure on a Large compute (see the load test in Docs/RELEASE_REPORT.md).
4. **Gemini.** The cost is small; the limit is the point. The free tier cannot keep up with 24 signals a day across several models, so texts fall back to the measured facts. A paid tier removes that.
