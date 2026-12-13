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

## DOON-110 retention and cleanup

The existing `prune-logs` pg_cron job keeps its 03:25 schedule and runs one top-level `CALL doon_retention.run_nightly()`. Submit that call on its own, outside any explicit transaction. The procedure commits after each table batch and moves between tables in turn. Each batch deletes at most 1,000 rows. Challenge batches delete at most 200 under the Expo send lock, which releases at each commit. The nightly caps are 80,000 provider ledger rows, 25,000 completed cron runs, 45,000 push challenges, 500 rule markers, and 250 completed ingestion trackers. The procedure stops starting batches after 90 seconds and leaves remaining work for later runs. Every cutoff uses database time.

| Records | Existing policy used by the migration |
| --- | --- |
| `provider_calls`, completed `cron.job_run_details` | 14 days. The unscheduled legacy quote worker keeps its existing three-day provider ledger cutoff if invoked. |
| `rule_runs` | Seven days in the collector and 14 days in scheduled cleanup. Preserve the marker for the latest eligible candle in each series. |
| `ingest_requests` | Two days in the ingestion worker and 14 days in scheduled fallback. Only requests with recorded completion are eligible for deletion. |
| `news_requests` | One hour before an unresolved request can enter missing-response observation. A reconciled news response still consumes its tracker in the response transaction. |
| `pipeline_requests` on main | 30-day answered-history window, with the current breaker sample protected. Older requests answered recently retain the existing 30-day window from the time the answer was recorded. Unanswered requests stay available for reconciliation. |
| `push_challenges` | Five minutes to prove ownership and one day before physical cleanup. Endpoint, account and installation budgets still count one hour of reservations, and the global budget still counts one minute. The scheduled job takes the Expo send lock before touching challenge rows. |

For ingestion and news, a tracker past its existing cutoff can record a missing response. A second probe can mark its outcome unknown if at least 15 seconds have elapsed since the first recorded observation and neither a queue entry nor a response is visible. The observation uses the database clock at the probe. An unknown outcome remains eligible for reconciliation, including when a response arrives asynchronously after the second observation. Only consuming a response establishes completion. Cleanup leaves shared pg_net storage under the extension's control. Unresolved legacy quote trackers also stay available for reconciliation. Foreground workers keep observation evidence on their own request rows and never update scheduled status while holding provider locks.

Authorized database operators can read `doon_retention.health` and `doon_retention.scheduled_run`. The singleton run record tracks committed deletes, skips, saturation, and the longest measured batch and challenge send-lock durations through commit. The lock measurement starts immediately before the nonblocking acquisition attempt and ends immediately after commit. `zero_work` is a completed run. `partial` means some work was skipped or the time budget ran out. `saturated` means a table hit its per-run cap. A failed batch rolls back independently, preserves prior progress, records its SQLSTATE, and reports a sanitized failure to pg_cron. An interrupted run with an expired deadline also appears failed. The operator check alerts on missing, disabled, failed, overdue, partial or saturated cleanup. Detecting a stopped scheduler still requires checking operator status independently.

DOON-105 retains its own pipeline execution and operator attempt lifecycle. It replaces the main pipeline reconciler, including its answered-request deletion. Review bounded deletion in that reconciler when DOON-105 is integrated. Cleanup health runs through the `circuit_check()` call shared by main and DOON-105's operator checks. Review the DOON-109 release acceptance and cleanup test registration when its validation workflow is integrated. Deployment stays disabled.

New app crash reports send a fixed fatal or uncaught code plus an enumerated platform. Older clients can use the existing RPC signature; unknown messages are stored only as `legacy_error`. Stacks, screen names, version text and other caller-supplied strings are discarded by the intake function. Historical `app_errors` need an owner decision on access, sanitization, retention and disposal, including backup copies.

Notification history, delivery batches and receipts, installations and tokens, operator alerts and attempts, pipeline runs, journals and preferences, terms and audit evidence, and published signals and provenance have no new deletion policy. Existing candle trimming rules remain in effect. A future owner decision must cover account export, security evidence and ambiguous provider outcomes before housekeeping changes any of those records.

Before deployment, verify extension permissions, scheduler timezone and health from an isolated staging rehearsal. Measure index-build locks during the migration and review the synthetic cleanup SQL and isolation checks. Recover through a reviewed forward migration. Already deleted rows can only be recovered from an approved backup.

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
