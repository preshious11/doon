# Release evidence

The integrated candidate is local. Record its exact revision, local evidence, remote required run IDs, operator approvals and recovery evidence independently. See [launch gates](LAUNCH_GATES.md). Local Docker replay includes real Vault; it does not verify hosted Supabase, device push, Realtime or restore rehearsal on an approved target. Both deployment workflows and the direct hosted deployment CLI remain disabled.

### Contract-changing PR checklist

- Identify affected schema and RPC contracts, then regenerate and review the committed database types.
- Update boundary validation and test malformed input, permissions and failure paths.
- Update environment ownership, operator procedures and rollout notes when their contracts change.
- Record local verification and exact remote CI evidence separately.

## Historical snapshot, 4 December 2026

## Numbers
- Strict entry rule: a signal whose price never touched the entry is "never entered". Two signals changed: PRIME/USDT (tp3_hit to cancelled, 3R removed) and BCH (to waiting). A full replay of all 293 real signals against candles now differs on 3 signals (the old replay's 28 were a faulty script).
- Headline (30 days): 266 closed, +105.98R before; 265 closed, +102.99R after. Live record (since the quality checks): 55 closed, +12.97R at final exit, 3 days, one market condition, profit factor 1.44, max drawdown 14.74R. Overall strict final-exit record is negative (about -52R over 266 signals); it must stay visible next to any positive figure.
- Published levels: the 306 original signals still hash to 308c6d80076117e4 (unchanged).
- Pipeline timeouts last 24 h: 0%. Gemini: free tier 20 requests a day per model; 52 requests and 22 refused on 4 Dec.
- Push: the 77.8% is 2 dead tokens out of 9 deliveries; dead tokens are removed on receipt.

## Load test (scratch database, 3,000 users, 1,000 open signals; first attempt at 10,000 users filled the free disk and briefly took production down, see below)
| Step | Before | After |
|---|---|---|
| Queue one signal to all users | timed out | 4.2 s for 3,000 (about 14 s at 10,000) |
| Hand 3,000 pushes to Expo | 100 a minute (30 minutes) | 3,000 in 2.8 s, up to 3,000 a minute |
| Signals lists (1,000 rows) | n/a | 368 and 417 ms; over 300 ms, mostly 145 ms network round trip plus about 1 MB payload; server time about 100 ms |
| Stats views | n/a | 157 to 274 ms |
Fix: indexes on notification_log and push_deliveries; dispatcher loops up to 30 batches a run. Applied to production.

## Incident
The first load test filled the shared free-plan disk and production stopped accepting connections for a while (Google sign-in returned 500). Scratch database dropped; production is 146 MB. Never repeat large tests on this plan.

## Item table
| Item | Status | Evidence |
|---|---|---|
| 1.1 strict entry | Done | migrations 0100/0300, test 40, replay 3 diffs |
| 1.2 Journal final-exit figure + sample | Done | migration 0200, Journal screen |
| 1.3 no result without sample and dates | Partly | Journal and Statistics checked; other screens not re-audited |
| 1.4 close invalid open signals | Done | none open fail validity (9 open) |
| 1.5 valid until | Done | earlier pass |
| 2.1 to 2.3 switch, breaker, self-check | Done | earlier pass |
| 2.4 timeouts, 2.5 Gemini | Done | numbers above |
| 3.1 load test | Partly | 3,000 users, not 10,000 (disk) |
| 3.2 RLS/stats at scale | Partly | stats views 157 to 274 ms at 3,000 users |
| 3.3 push | Done | indexes, batching, 77.8% explained |
| 3.4 email at volume | Partly | gate 18 lists custom SMTP setup; no code needed |
| 3.5 costs | Done | Docs/COSTS.md |
| 4.1 operator alerts | Done | earlier pass; "error rate up" alert not added |
| 4.2 status view and weekly per-rule | Done | earlier pass |
| 4.3 crash reporting | Done | own table, no personal data |
| 4.4 maintenance and min version | Done | migration 0400 on production, test 41 |
| 4.5 runbook tracked | Done | Docs/RUNBOOK.md |
| 5.1 backups | Partly | daily dump task exists (last run result was an interruption code), new 09:00 check task; restore tested earlier; Pro plan/PITR owner |
| 5.2 anonymise | Done | earlier pass |
| 5.3 RLS | Done | 60 of 60 tables have RLS, 28 policies, test 39 |
| 5.4 secrets | Not redone | earlier pass found none in bundle |
| 5.5 npm audit | Partly | 3 moderate, in expo itself, no fix without a major upgrade |
| 5.6 deletion and export | Done | test 42, export migration 0600 on production, test 43, Profile > Download my data (not seen on a device) |
| 5.7 rate-limit tests | Not done | |
| 5.8 age/region gaps | Done | no minimum age, region list, governing law or export route in the terms |
| 6.1 to 6.5 screen sweep, accessibility, performance, states, deep links | Not done | |
| 6.6 store prep | Done | Docs/STORE_PREP.md |
| 6.7 OTA channels | Done | RUNBOOK |
| 6.8 my-edits-review | Not merged | diffs reviewed (package patch upgrades, boot screens use Screen, auth callback); sign-in could not be tested because the emulator stayed black |
| 7.1 launch gates | Done | Docs/LAUNCH_GATES.md |
| 8.1 tests | Done | tsc clean, lint clean, 208 app tests, all database tests on a rebuilt scratch database |
| 8.2 replay | Done | strict replay |
| 8.3 hash | Done | unchanged |
| 8.4 emulator walk | Not done | the development build stayed on a black screen and never reached Metro; throwaway user deleted, 0 rows left |
| 8.5 breaker fire on device | Not done | tested earlier on scratch DB; not on a device this pass |
| 8.6 merge and tag | Not done | not merged to main because 8.4 failed |

## Verdicts
- (a) Technically sound: GO WITH CAVEATS. Database, tracking and tests are sound. The app UI was not re-walked on a device in this pass.
- (b) Ready for public launch from the engineering side: NO-GO. Unwalked app, no rate-limit tests, no screen sweep, no 10,000-user test.
- (c) Ready for the stores: NO-GO. Needs owner items (accounts, hosted legal pages, support email, financial declaration, age rating, lawyer review) and the record is negative.
