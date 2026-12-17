# Launch gates (state of 17 Dec 2026)

For the integrated candidate, collect these approvals independently:

| Gate | Required evidence |
| --- | --- |
| Local integration | Combined offline, PostgreSQL, schema drift, frozen Edge, isolation, and genuine Vault evidence from the candidate. |
| Remote required CI | Successful edge, offline and postgres jobs for the exact revision and approved manifests. |
| Owner policies | Disposition for the decisions in [architecture](ARCHITECTURE.md). |
| Hosted Supabase | Approved staging target, verified TLS and identity, migration and Edge acceptance. Local Vault tests do not cover this. |
| Device and Realtime | Device push and receipt reconciliation, protected Realtime including reconnect and DELETE, terms and account switching. |
| Recovery | Private backup integrity and scratch restore rehearsal against the release. |
| Authorization | Explicit owner approval, approved workflows, and signed staging attestation before any production promotion. |

Both deployment workflows and the direct hosted deployment CLI remain disabled.

## Historical planning snapshot, 17 Dec 2026

Status: DONE, OPEN (someone must still act), BLOCKED (cannot move until another thing is done). "Who" says who must act.

| # | Gate | Status | Who | Notes |
|---|---|---|---|---|
| 1 | Upgrade the Supabase plan: daily backups and point-in-time recovery | OPEN | Owner | Free plan today: no backups from Supabase, no PITR (`pitr_enabled=false`). Dashboard > Project settings > Billing: choose Pro, then Database > Backups: turn on daily backups, and the Point in Time Recovery add-on (needs a Small compute or larger). Until then the only safety net is the logical dump (daily 03:30, plus one before each migration and deploy). |
| 2 | Restore from a dump proven | DONE | Code | 51 of 51 tables restored into doon_test and recounted. Repeat after any schema change. |
| 3 | Data licences, per provider | OPEN | Owner | Binance and Gate (crypto candles and quotes), Twelve Data (forex, stocks, commodities, indices), news feeds (headlines and images), TradingView widget (chart). Read each provider's terms for display in a public app and for redistribution of prices and signals; paid tiers are likely needed for public release. Not a code task. |
| 4 | Store developer accounts | OPEN | Owner | Google Play Console (one-off fee) and Apple Developer Program (yearly fee). iOS also needs a bundle identifier in app.json (none set; owner decides the id). |
| 5 | Financial features declaration | OPEN | Owner | Play Console "Financial features" and Apple's financial-app review answers. State plainly: no trading, no holding of funds, signals are information only. |
| 6 | Legal pages | PARTLY | Owner + lawyer | Terms of use and Privacy policy exist in the app and in the database (versions 24 and 27 Nov). They must be hosted at public web addresses for the store listings and reviewed. |
| 7 | Support email | BLOCKED | Owner | The `support_email` flag is unset, so "Contact us" is hidden. Set it (and a real mailbox) before release. |
| 8 | Lawyer's review per country | OPEN | Owner | Signals about financial instruments are regulated differently by country (investment-advice and promotion rules). Needed for every country you release in. |
| 9 | Forward-test criterion: 100 closed signals, more than one market condition, strict record positive | OPEN | Time | See the live record line on Statistics. Since the quality checks: 51 closed, strict +14.12R (about 3 days, one market condition). |
| 10 | Operator alerts reach the owner | OPEN | Owner | Alerts are written and sent when a phone or email is set. Set your phone token and email in `operator_settings` (see RUNBOOK) and add a Resend key for email. Without that, alerts only wait in the table. |
| 11 | Gemini plan large enough | OPEN | Owner | The free tier allows 20 requests a day per model. Texts fall back to measured facts, so signals are never held back; for written explanations on every signal upgrade the plan. |
| 12 | Push delivery proven on a real device | OPEN | Owner | Steps in the final report; receipts and retries are live. |
| 13 | Build from a clean tagged commit | OPEN | Owner | Use `node scripts/check-build.cjs preview` after the merge and tag. |
| 14 | Crash reports collect no personal data | DONE | Code | Own table, error text and platform only. |
| 15 | iOS | BLOCKED | Owner | No bundle identifier, no Apple account; local iOS builds are not possible on Windows. |
| 16 | Written claims such as "vetted" and "Signals you can trust" checked by someone outside | OPEN | Owner | Not reviewed by code. The strict record is negative (see RELEASE_REPORT), so claims about reliability need an outside check before any store listing. |
| 17 | Hosted privacy policy, terms and a minimum age decision | OPEN | Owner + lawyer | Terms have no age limit, region list, governing law or data-export route. |
| 18 | Custom email sender | OPEN | Owner | Supabase built-in email is limited to a few messages an hour. Set a custom SMTP (for example Resend) in Authentication > Emails > SMTP, with a verified sending domain. |
| 19 | Paid Supabase plan, paid Gemini tier, market data licences and attribution | OPEN | Owner | See Docs/COSTS.md. |
| 20 | Store test account for reviewers | OPEN | Owner | Steps in Docs/STORE_PREP.md. |
| 21 | DAU ceiling before delta sync | OPEN | Code | Current catalogue load: ~1,792 KB uncompressed per session (closed signals 1,427 KB, 79.6%). On a 3.5 GB/month ops budget this supports ≈ 68 daily active users. Delta sync (gate 22) must ship before launch if you expect more. Measured 2026-12-17 on local database. |
| 22 | Delta sync: DELTA-SYNC-001 | OPEN | Code | Cache the catalogue on the phone; on each open, fetch only rows changed since last sync (`updated_at > last_sync`) for signals, prices, news and platforms. Cache closed-signal history locally; lazy-load older pages on demand. Send only the columns each screen needs. A returning user's session should transfer < 10 KB on a quiet day vs ~1,792 KB today. Required before the user count meaningfully exceeds 68 DAU. No UI or copy changes needed. |
