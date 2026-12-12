# Runbook

All SQL below can be run from the Supabase dashboard SQL editor, or with `node supabase/dev/...` scripts from the repo using the credentials in `.env.local`.

## Pause and resume publishing
- Pause everything now: `update app_flags set value = 'true' where key = 'publishing_paused';`
- Resume: `update app_flags set value = 'false' where key = 'publishing_paused';`
- Open signals keep being tracked while paused. A candidate that arrives while paused is rejected with "publishing is paused by the owner".
- Pause one rule: `update vetting_settings set value = 'false' where key = 'rule_enabled:breakout';` (or `ema_cross`). Pause one timeframe: `key = 'timeframe_enabled:1h'` (also `4h`, `1d`). Breakout is already off.

## The circuit breaker
It stops publishing by itself and sets `circuit_breaker_tripped` to `true`. It never resumes by itself. Read why: `select * from circuit_events order by at desc limit 3;`. Fix the cause, then resume: `update app_flags set value = 'false' where key = 'circuit_breaker_tripped';`.
Triggers: a market's newest candle too old while open (crypto 180 min, others 300); six pipeline failures in a row; more than 8 signals in an hour (history: at most 4); five or more assets jumping over 20% in one candle; five scheduled jobs failing in 15 minutes. Limits live in `vetting_settings` (keys starting `breaker_`).

## The status view
`node supabase/dev/status.js` prints: last candle per market, last pipeline call and success, timeouts today, signals today, text queue, push delivery rate, Gemini requests today, last backup, breaker and pause state, waiting alerts, last self-check, database size, the weekly summary and the latest alerts. `node supabase/dev/report-gemini.js` prints Gemini requests and pipeline timeouts per day and says when the limit is reached.

## Alerts and what they mean
| Alert | Meaning | What to do |
|---|---|---|
| circuit_breaker | Publishing was stopped automatically | Read circuit_events, fix, resume |
| pipeline_stalled | No successful pipeline answer for 20 minutes | Check the Supabase status page and Edge Function logs; redeploy if needed |
| self_check | The daily check found a problem | `select details from self_check_results order by at desc limit 1;` |
| push_failures | More than 30% of pushes failed in a day | `select * from push_delivery_report order by sent_at desc limit 20;` |
| gemini_quota | Text provider near or at its daily limit | Nothing breaks: signals show measured facts. Upgrade the plan for more written texts |
| backup_failed | The backup check found an incomplete or old dump | Run `node supabase/dev/backup.js`, then `node supabase/dev/check-backups.js` |
| database_size | Database near the plan limit | Upgrade the plan or trim old candles |
| pause_recommended_* | A rule or timeframe is negative over 30+ closed signals since the quality checks | Your decision. Nothing is paused automatically |
Set where alerts go: `insert into operator_settings (key, value) values ('push_token', 'ExponentPushToken[...]'), ('email', 'you@example.com') on conflict (key) do update set value = excluded.value;` For email also store a Resend API key in the vault under `resend_api_key`. These values are private (not in app_flags, which every signed-in user can read).

## Restore from a backup
Backups are folders in `C:\Users\<you>\doon-backups` with one `.ndjson` file per table. 1) Rebuild an empty copy of the schema: `node supabase/dev/replay.js --name doon_restore --keep`. 2) Load the data: edit `supabase/dev/restore-check.js` target or run it for doon_test: `node supabase/dev/restore-check.js <backup folder>` (it recounts every table and then anonymises people's data). 3) For a real recovery on the live project, restore the Supabase backup from the dashboard (Database > Backups) once the plan is upgraded; the dump is the fallback.

## Roll back a migration
Every migration has a rollback file with the same name in `supabase/rollbacks/*.down.sql`. Take a backup first (`node supabase/dev/backup.js --label before-rollback`), run the file in the SQL editor in one transaction, then delete the row from `supabase_migrations.schema_migrations` for that version. Data migrations (the corrections) are rolled back with `audited_signal_result_change`, using the old values in `signal_audit`.

## Roll back the edge function
`git checkout <earlier commit> -- supabase/functions/run-pipeline` then `node supabase/dev/deploy-function.js`. The earlier version is in git history; the deployed version number is shown by `npx supabase functions list --project-ref etiqisoxcvfiokptdfyd`.

## Daily routine (5 minutes)
`node supabase/dev/status.js`, read any alert, and check the backup line. Weekly: read the weekly summary and decide on any pause recommendation.

## Maintenance mode and minimum version
Both are rows in `app_flags`, read by the app before sign-in (`app_status()`); if the check cannot be reached the app opens normally.
- Maintenance on: `update app_flags set value = 'true' where key = 'maintenance_mode';` The app shows a "Doon is being updated" screen. Off: set it back to `'false'`.
- Force an update: `update app_flags set value = '1.0.3' where key = 'min_app_version';` Older builds show "Update needed" with a Play Store link. Reset to `'0.0.0'` to remove it.

## Data export and account deletion
- Export: Profile > Profile details > Download my data (`export_my_data()`, own rows only, no device tokens).
- Deletion: Profile > Delete account. It removes the sign-in and, by cascade, every row with that user id; push delivery rows go through the notification log. Test 42 fails if a new user table is added without a cascading link.

## Checks that run by themselves (Windows Task Scheduler on the owner's PC)
- DoonDailyBackup, 03:30: logical dump. DoonBackupCheck, 09:00: fails loudly if the newest dump is older than 36 hours or incomplete; the result is appended to `C:\Users\VICTUS\doon-backups\check.log`. The PC must be on at those times; with the Supabase Pro plan, use Supabase's own daily backups and PITR as well.

## Over-the-air updates and rollback
Channels are `preview` and `production` (see eas.json). Publish with `npx eas-cli update --channel preview --message "..."`. To roll back, republish the previous good commit to the same channel (`eas update:republish`). Database changes are rolled back separately with the file in `supabase/rollbacks/`.

## DOON-108: server-side terms enforcement

Deploy `20261211000200_server_terms_enforcement.sql` transactionally with the matching application release. Refresh the PostgREST schema cache and verify `terms_status()` before opening the application. Old clients load product data before checking terms: denied tables/views now return no rows, and `quiet_market_summary()` raises `terms_required`. Require an application upgrade to avoid misleading empty catalogues or a bootstrap loading loop. The existing minimum-version gate fails open when unreachable; database enforcement remains authoritative. Do not remove terms policies or restore access as an old-client workaround. This migration is forward-only; application rollback must retain the new bootstrap contract.

### Protected operations and exceptions

`terms_eligible()` derives the identity from `auth.uid()`. It requires a complete, valid current legal document pair, a matching `profiles.terms_version`, and a non-null, non-future server acceptance timestamp. Missing/invalid configuration denies product access. No identity or timestamp argument is exposed. `terms_status()` returns `accepted` or `required` with `version`, or `unavailable` without account details. The client adds `checking` while reconciling.

Restrictive policies protect all authenticated operations on `latest_prices`, `signals`, `signal_events`, `news_articles`, `news_article_assets`, `market_alerts`, `lessons`, `signal_marks`, `rule_lessons`, `market_context`, and `journal_entries`. Existing ownership, internal-alert filters and write privileges still apply. Journal SELECT/INSERT/UPDATE/DELETE require acceptance. Product tables remain read-only to the application.

The guarded views are `signal_stats`, `results_scope`, `results_equity_curve`, `results_summary`, `signal_history`, `journal_view`, `journal_summary`, `rule_lessons_current`, `results_strict`, and `live_record`. All except `signal_history`, `results_strict`, and `live_record` use invoker security. Those three retain their existing owner execution to read private audit/settings data and have explicit outer eligibility guards; no private-table privileges were added. Aggregate views return no rows to ineligible users, including otherwise-empty summary rows. `quiet_market_summary()` checks eligibility before executing its existing business query.

The explicit exceptions are authentication/password recovery/logout; `current_legal()` and `accept_terms(text)`; own-account profile and preference management; `delete_my_account()` and `export_my_data()`; `app_status()` and existing bounded error reporting; and push installation/ownership control, acknowledgement and revocation. Public UI copy, application flags, experience levels, asset/platform metadata, results-method disclosures and source disclosures remain bootstrap information. Price data is separately protected. `results_metrics(jsonb)` remains callable because it computes only from caller-supplied values. Account deletion cascades and internal ingestion/publication workers do not depend on a user's acceptance. Administrator-only monitoring remains restricted.

Notification preferences can be opened from the blocked terms screen after own-account hydration. Product subscriptions/catalogue requests wait for accepted terms; recovery/legal routes do not. Onboarding completion is a preference, never proof of consent. Read markers and device-local theme/haptics retain their existing boundaries.

### Publishing a new version

Use a new immutable version identifier for every legal change. The owner-only `public.activate_terms(version, documents)` inserts exactly two documents and activates their version in the same transaction. Each document has `kind` (`terms` or `privacy`), non-empty `title`, non-empty `updated_label`, and a non-empty `sections` array containing non-empty string `heading`/`body` fields. Pass the reviewed document JSON as a bound parameter; do not interpolate document content into SQL. Neither authenticated nor service roles can execute activation.

In a fresh READ COMMITTED transaction, set a short local lock timeout, call `activate_terms`, and commit. On timeout/deadlock, roll back the entire publication and retry only as a fresh administrator transaction. Do not read protected views or call `current_legal()` in that publishing transaction before acquiring the activation lock; prepare the reviewed JSON separately. The operation inserts both documents before updating the pointer, and any validation/write failure rolls everything back. Existing document rows cannot be edited/deleted/truncated. Direct administrator writes to the version pointer are also validated; deletion/truncation of required configuration is refused. Acceptance history is not rewritten during activation, and repeated acceptance of the same version preserves its existing timestamp.

Activation uses exclusive transaction advisory lock `(108,1)`; eligibility/acceptance use the shared lock. Protected operations already authorized may finish before activation commits. Operations waiting behind activation see the new version and require renewed acceptance. Other transaction isolation levels are rejected for this boundary, preventing an old repeatable-read snapshot from authorizing work after a cutover. Read-only READ COMMITTED requests are supported. Application roles never hold the exclusive activation lock. Lock order is the existing push send gate when applicable, then the terms gate, then account/registration/delivery rows. Activation itself never acquires the push gate.

### Push and client behavior

Content dispatch checks the recipient before constructing deliveries; suppression records `notification_log.status='skipped', error='terms_required'`. Initial ready and retry deliveries are checked again under the shared terms lock immediately before transactional `pg_net` enqueue. Suppression records `push_deliveries.status='failed', error='terms_required'` and clears `next_retry_at`, retaining previous request/ticket/receipt identifiers and attempt counts. Reacceptance does not automatically replay suppressed messages. Receipt reconciliation for already submitted deliveries continues unchanged. Silent endpoint-verification challenges are account-control messages and are not suppressed by this content rule.

Already submitted external pushes cannot be recalled: an enqueue authorized before activation may reach the provider/device after activation. DOON-102 retry rules and DOON-103 exact-generation ownership, expiry and revocation locks remain in force.

The client pins the originating credential and aborts acceptance/status RPCs on account change or a ten-second transport deadline. Old callbacks and responses cannot authorize a different account generation or required version. Ambiguous acceptance writes trigger canonical status reconciliation without resubmitting acceptance. Foreground, network/realtime reconnect and version events suspend cached authorization while checking; periodic reads also reconcile missed events. Failed/malformed status reads become unavailable. The gate always offers legal reading, export, sign-out and confirmed account deletion. Account status changes do not remount device-local preferences.

### Validation and integration acceptance

Local fixtures are `supabase/tests/isolation/terms.sql`, `terms.spec`, `terms-push.sql`, `terms-push.spec`, and `terms-preferences.sql`; use a disposable socket-only database with network-disabled extension stand-ins. The existing push delivery and ownership specs still apply; content-delivery users now have explicit current acceptance in fixture setup. Inspect `isolationtester` output for actual `ERROR:`/assertion failures, not the occurrence of the SQL column name `error`.

Local tests validate table authorization and publication membership, not hosted Supabase Realtime delivery. Real Realtime acceptance remains unverified: test existing subscriptions across activation, reconnect behavior, isolation level, and DELETE events (which have different RLS/payload behavior). The local PostgreSQL instance does not run the Supabase Realtime service; do not treat SQL policy tests as that acceptance.

DOON-105 is not required. Main's own-account preference writes remain available. An isolated ordered replay with DOON-107's migration confirms that its atomic preference RPC can disable notifications and complete onboarding without authorizing product access; revision conflicts and direct-write denial remain intact. When DOON-107 merges, repeat application integration tests for preference hydration before catalogue readiness, notification recovery, concurrent saves and scope changes. Preserve DOON-107's RPC path and revision checks when resolving the shared `setup-context.tsx`/notification-screen changes.

The verified main baseline has ten existing offline failures and a full SQL runner blocked by fixture inventory issues (`15_quality_gates.sql`, `38_protection.sql`, and discovery). These are outside DOON-108. A focused product-fixture comparison also reproduces an existing `signal_audit_reason_check` failure in `25_signal_immutability.sql`; do not interpret it as a terms regression. Real extension integration, two-device foreground/upgrade flows, and the coordinated older-client rollout remain deployment acceptance conditions.

Final local verification against `7940c610f8697a9ad81ff9aaa683c8c8d79bad3a`: offline suite 280 passed / 10 unchanged failures (main: 266 passed / 10 failures); 14 new terms tests and all 33 focused frontend terms tests passed. TypeScript and changed-file ESLint passed. Migration replay passed before the existing fixture inventory blocker. Focused terms authorization, push suppression and main/DOON-107 preference compatibility SQL passed. Two-session tests passed all three terms cutover, two push cutover, fifteen existing delivery and three existing ownership permutations. The broader 41-case product fixture comparison improved from 39 to 40 passing cases because protected `signal_stats` now uses invoker security; the existing audit-reason failure remains. Another 23 existing focused security/legal/account cases passed. No hosted services or live push providers were contacted.
