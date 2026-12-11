# Runbook

Run administrative SQL as the database owner. Operator reporting uses the dedicated login described below.

## Pause and resume publishing
- Pause everything now: `update app_flags set value = 'true' where key = 'publishing_paused';`
- Resume: `update app_flags set value = 'false' where key = 'publishing_paused';`
- Open signals keep being tracked while paused. A candidate that arrives while paused is rejected with "publishing is paused by the owner".
- Pause one rule: `update vetting_settings set value = 'false' where key = 'rule_enabled:breakout';` (or `ema_cross`). Pause one timeframe: `key = 'timeframe_enabled:1h'` (also `4h`, `1d`). Breakout is already off.

## Pipeline health

Each cron invocation creates a UUID in `pipeline_runs`. Set the restricted `operator_settings.pipeline_endpoint` value (the `value` for key `pipeline_endpoint`) to the project's HTTPS run-pipeline function URL. Provision a private, gateway-valid bearer credential in Vault as `pipeline_cron_secret` and the matching Edge secret as `CRON_SECRET`. Use a credential issued for the scheduler. The public anonymous key is unsuitable. Missing configuration records a failed attempt without sending a request. Manual invocations should use `invoke_run_pipeline()` so the database allocates the identity.

| Required Edge stage | Responsibility |
|---|---|
| ingest_candles | Schedule eligible candle requests under the existing feed quotas |
| collect_candidates, vet_pending, publish_approved | Generate, vet and publish candidates through the existing publication gate and locking |
| track_outcomes | Update open signal outcomes |
| detect_alerts, dispatch_pushes | Run the existing detector and initiate pending user delivery through its existing queue |

Optional stages refresh external quotes, generate explanations and close text, and refresh sentiment. Their failures leave the required-stage result visible. Quote counters use one operation per asset/provider refresh, including Finnhub's paired lookup. `stored` requires a successful quote write. Quota refusal before fetching increments `rate_limited` without an HTTP attempt. Fresh data and missing optional keys count as skips. AI counters count work items.

The database records each required operation and its result in one transaction. The two-minute Edge lease fences writes by run UUID. Independent pg_cron jobs still call their own functions. `pipeline_requests` tracks transport and `pipeline_runs` tracks execution. The request ID joins them. A missing response becomes terminal after two minutes at the next reconciliation. Finished timestamps come from the execution. Unanswered requests and expired leases never advance last success.

`operator_status.last_pipeline_success` is the last completion of **all required stages**. A `partial_failure` completed those stages but lost optional work. A `zero_work` completed all stages with no stored or required work. Required failures, unstarted attempts and expired leases count toward consecutive failures. An overlap skips the new invocation. The status row includes per-stage results, duration, provider counts, existing candle timestamps, cron health and alert attempt totals. The operator CLI also lists the latest attempt for each recent alert channel.

The watchdog allows 20 minutes after installation before checking missing, inactive or overdue jobs. **An in-database watchdog cannot independently detect a complete database or scheduler outage.** Its observations resume when the database and scheduler run again.

## Circuit breaker

Apply migration 20261210000200 in one transaction during a coordinated maintenance window. Pause the Edge invocation cron and drain existing Edge requests before applying it, then deploy the matching Edge function and resume the job. Use a bounded lock timeout and retry the whole transaction if locks cannot be acquired. Trigger creation takes table locks, and historical redaction updates candidates and signals and can fire their existing mirror triggers. Size the window using an isolated restore. Retain an access-restricted backup under the existing expiry policy. This redaction has no data-restoring down migration. Rollback requires a coordinated compatible database and Edge release.

An optional write that has acquired the run-row share lock completes before lease takeover can commit. Takeover waits for that transaction, and subsequent writes from the expired run fail the lease check. Required stages hold the run-row update lock through their operation and outcome recording.

Six consecutive failed pipeline attempts trip the breaker at the default setting. The existing market-hours checks isolate stale candles by market. The existing cooldown and daily automatic recovery limit apply. A pipeline trip requires a subsequent recent execution that completed all required stages before automatic recovery. An owner can inspect `circuit_events` and manually resume with `update app_flags set value='false' where key='circuit_breaker_tripped'`. The separate publishing pause remains under owner control.

## Read-only operator reports

Run `node supabase/dev/status.js` for health and `node supabase/dev/report-gemini.js` for daily request and timeout totals. Set `DOON_MONITOR_HOST` (certificate DNS name), `DOON_MONITOR_PORT`, `DOON_MONITOR_DATABASE` and `DOON_MONITOR_PASSWORD`. Supply `DOON_MONITOR_CA_FILE` for a private CA. The CLI uses verified TLS and the fixed login `doon_monitor`. DOON-106 validation settings have a separate purpose and credential boundary.

Provision the dedicated PostgreSQL login without memberships, ownership, database CREATE/TEMP, schema CREATE, table writes, or access to application schemas. Grant CONNECT to the reporting database, USAGE on `doon_reporting`, and SELECT on its views. If the role already exists, the migration supplies the last two grants. Provision the password via your secret manager. Check effective privileges inherited through PUBLIC. Where PUBLIC grants TEMP or application-schema USAGE, inventory existing consumers and grant their required access explicitly before removing the shared grants. The CLI rejects an overprivileged login.

Operator alert history records channel, attempt, request ID and outcome. A successful Expo ticket or email submission acknowledgement means `provider_accepted`. A timeout, ambiguous answer or missing response means `unknown` and ends automatic retry. Confirmed HTTP 429 and local enqueue failures can retry twice with backoff. A mixed terminal result appears as `partial`. Historical `sent` rows become `unknown`; their former enqueue times cannot establish provider acceptance.

The migration redacts historical signal/candidate failure histories, model labels, provider alert and pause messages, and pipeline request errors in place. The pg_net queue temporarily contains credentials and destinations required for transmission. Application roles cannot read the spool. Reconciliation discards matched raw responses after extracting codes and counts. For retained pre-migration backups or platform logs, restrict access and apply the owner's expiry policy. Apply the redaction migration to an isolated restore before granting application access. No live data inspection or export is needed.

## Alerts and what they mean
| Alert | Meaning | What to do |
|---|---|---|
| circuit_breaker | Publishing was stopped automatically | Read circuit_events, fix, resume |
| pipeline_stalled | No successful required-stage execution for 20 minutes | Check the Supabase status page and Edge Function logs; redeploy if needed |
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
