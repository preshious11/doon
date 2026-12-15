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

## DOON-111 market data and unresolved outcomes

The owner-only status command includes an unresolved count and the oldest unresolved signal with the asset, timeframe, missing interval, original cutoff and reason. This read adds no notification. An unresolved signal still holds its active risk slot and stays out of closed results. A completed bar must cover the original cutoff for expiry or session-close settlement. A missing partial interval, unverified legacy cursor, or unavailable history may require operator review. A quote or a later full bar cannot establish what happened before the cutoff. The current lifetime is measured from publication, which is normally between candle boundaries. A signal that reaches such an expiry without an earlier verified terminal event can remain unresolved indefinitely under the present evidence policy.

Hourly publication has a 15-minute window. Binance, Bybit and Gate hourly request suppression can also run for 15 minutes. If the first poll misses valid completion evidence, the next poll may recover history but arrive too late to publish. Binance, Bybit and Twelve Data intraday require a request after close and a later aligned bar in the same response. Gate uses its explicit completion flag. A Friday session-final bar without an explicit flag can wait for the next session to be certified. Non-crypto daily bars lack an approved closing rule. The current crypto adapters supply no verified live-trade quote, so crypto entry tracking depends on the existing completed-bar path.

Before rollout, reconcile DOON-105 telemetry, execution state and its breaker definitions with the validated-candle checks. Keep DOON-108 terms eligibility on reads and notifications. The combined DOON-110 and DOON-111 ingestion worker must use bounded cleanup that retains unresolved transport evidence. Deploy the compatible database schema before the Edge and app versions and account for older clients that still display receipt age. These notes leave the existing deployment guards in effect.
