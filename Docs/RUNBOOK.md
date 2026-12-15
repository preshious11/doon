# Runbook

Operational SQL requires separately approved administrator access. DOON-109 release utilities do not read `.env.local`; deployment uses the reviewed release workflows and explicit environment-scoped credentials described below. Do not use legacy operator scripts as CI deployment steps.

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
| backup_failed | The backup check found an incomplete or old dump | Run the scheduled archive checks below and inspect the task result |
| database_size | Database near the plan limit | Upgrade the plan or trim old candles |
| pause_recommended_* | A rule or timeframe is negative over 30+ closed signals since the quality checks | Your decision. Nothing is paused automatically |
Set where alerts go: `insert into operator_settings (key, value) values ('push_token', 'ExponentPushToken[...]'), ('email', 'you@example.com') on conflict (key) do update set value = excluded.value;` For email also store a Resend API key in the vault under `resend_api_key`. These values are private (not in app_flags, which every signed-in user can read).

## Restore from a backup
New backups use `node supabase/dev/backup.js <absolute-private-output-prefix>`. This requires an independently approved release configuration, a dedicated read-only backup login, verified TLS and a compatible local `pg_dump`. It creates `<prefix>.private/database.dump` and `manifest.json` from one exported repeatable-read snapshot. The archive contains private account data; use owner-controlled encrypted storage and ACLs, never Actions artifacts. Vault, global roles and platform configuration are not included and require a separate recovery plan.

Use a separate private root for each environment. A completed archive within the last 24 hours skips the next backup in that root. Use `--full` for the weekly full archive. The default slim archive keeps the definitions of `public.candles`, `public.provider_calls`, `public.ingest_requests` and `public.rule_runs` and omits their data. An explicitly approved backup may use `--force` to override the local 24-hour limit. The manifest records the mode, skipped table data, force flag and actual archive bytes. Target identity, TLS and read-only checks apply to every invocation. A leftover `.doon-backup.lock` requires operator review to confirm the prior backup process stopped before removing the lock.

Offline verification compares the archive's table and table-data inventory with the manifest. Restore verification expects tables with omitted data to exist and be empty in the rehearsal database. Monitor results include archive bytes for operator accounting. The monitor needs neither database credentials nor a database write path.

An owner must perform the actual restore in an isolated, access-restricted rehearsal environment, then restore the DOON-106 role/identity contract before running `node supabase/dev/restore-check.js <manifest.json>`. Supply the independently recorded manifest SHA-256 through `DOON_RESTORE_MANIFEST_SHA256` and the ordinary DOON-106 approval/fixture credentials. The command verifies archive integrity, complete table inventory and row counts using read-only transactions. It no longer truncates tables, disables triggers, imports private data or anonymizes implicitly. Schema, permissions and application acceptance tests remain necessary; row counts are not proof of full recovery. Do not put production data into the PR validation lab. Schedule retention and secure disposal independently.

## Roll back a migration
Rollback coverage is incomplete: the DOON-109 base has 136 migrations and 65 matching down files. Never automatically execute down files or delete migration-history rows. Prefer a reviewed forward correction. If restore is necessary, use rehearsed recovery evidence and a compatible database, Edge and application release. Security and diagnostic-redaction migrations may be intentionally irreversible.

## Roll back the edge function
Select an immutable known-compatible release and promote its reviewed recovery plan. Standalone `deploy-function.js` and single-file `apply-migration.js` now fail closed. Both Edge Functions must remain compatible with the deployed schema; copying an earlier function into a dirty checkout is not a release.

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
- Configure DoonDailyBackup to run `node supabase/dev/backup.js "<private-root>/doon-backup-YYYYMMDDTHHMMSSZ"`, substituting the actual UTC start time. Configure DoonBackupCheck to run `node supabase/dev/check-backups.js "<private-root>" production` after the expected backup window. Use separate roots for staging and production. Capture the process exit status and route nonzero results through an independently approved operator alert integration. The monitor verifies the newest current-format archive, its manifest age, length, SHA-256 and a full decode by local `pg_restore` without connecting to any database. Legacy NDJSON retains its separate recovery procedure and does not satisfy the scheduled check. Run both tasks under restricted local accounts with private archive storage and ensure Task Scheduler records and escalates failures.

## Over-the-air updates and rollback
OTA is not configured or supported by this release contract. EAS preview and production are native build profiles, not evidence of working OTA channels. Native binaries must match the reviewed application version; introducing updates/runtime policies requires separate validation.

## DOON-109: CI and release safeguards

Both deployment jobs have a literal `if: ${{ false }}` condition, and the release CLI rejects direct execution before reading release configuration. A separate, approved code change is required to enable either entry point. Provisioning an environment variable or dispatching a workflow cannot activate deployment.

### Validation and honest coverage

`validate.yml` runs on PRs and main pushes with only `contents: read`, no deployment secrets, no persistent checkout credentials and no self-hosted runner. Fork code is untrusted; never move it into `pull_request_target` or a privileged job. Actions are pinned to commits, Node to 22.14.0, Deno to 2.1.4 and the PostgreSQL image to a digest. Dependency changes still need review; pinning does not make untrusted packages safe.

Required jobs run offline Node tests, TypeScript, ESLint, migration naming/uniqueness/forward-order/immutability checks, SQL fixture inventory, native Edge checks and a network-none socket-only PostgreSQL lab. All failed required steps fail the job. The disposable lab mounts no host files and uses no hosted credentials; it complements rather than replaces DOON-106's independently approved TLS runner. Its superuser fixture setup is confined to synthetic data in that disposable container. It runs registered SQL cases and every reviewed concurrency permutation, labels real Vault unsupported, reports invalid inventory and returns nonzero for incomplete coverage. New concurrency specs require explicit inventory review. Supabase extensions, Realtime and devices remain separate acceptance tests.

At the verified main baseline there are 266 passing offline tests and 10 failures. Files `15_quality_gates.sql` and `38_protection.sql` differ from reviewed fingerprints; files 40–50 are absent from the manifest. Do not regenerate hashes, add exclusions, use `continue-on-error`, or accept a successful subset as release approval. CI remains red and promotion blocked until independently reviewed remediation and required integration evidence exist.

### Independent environment provisioning

Use separate staging infrastructure, not a database on the production cluster. Provision separate Auth settings, credentials, synthetic accounts and application identity. No production copies belong in staging/PR labs. Egress must be contained independently of application SQL and remain contained throughout replay: historical migrations schedule jobs and contain hosted destinations. Verify `cron.launch_active_jobs=off`, drain running jobs and the pg_net queue, and prevent external calls from Edge/SQL. The executor checks stopped/drained/empty database state; the owner must independently attest network containment. If the platform cannot provide that guarantee, deployment remains blocked. No automatic scheduler restart is performed.

Create GitHub `staging` and `production` environments with required reviewers, prevent-self-review, administrator bypass disabled and exactly one branch policy: branch `main`. Protect main and workflow changes; limit who can edit environments/secrets and bypass branch protections. The executor requires main to be protected, inspects environment controls through the GitHub API and fails if they cannot be verified. Confirm these features are available for this repository/account before enabling anything.

Provision a separately owned `doon_release` schema. Its owner must be a distinct NOLOGIN role not assumable by deployment or backup logins. Provision exactly one row in `doon_release.identity(environment text, project_ref text, cluster_identity text)`; grant SELECT only. Deployment/backup logins must not own the database, identity table or schema, and must have no CREATE on this schema. Maintain `doon_release.migrations(version text primary key, sha256 text not null, source_sha text not null, statements_sha256 text not null)` under that same independent owner. Grant migration login SELECT/INSERT only, never UPDATE/DELETE/TRUNCATE/TRIGGER. The source hash is SHA-256 of LF-normalized migration text; statements hash is SHA-256 of JSON encoding of the deployed statements array with LF-normalized strings. Independently reconcile existing history before populating this ledger; do not blindly adopt live hashes. Missing or changed history blocks deployment.

The migration login owns only required application migration objects and has no SUPERUSER/CREATEDB/CREATEROLE/REPLICATION/BYPASSRLS; separately review any extension/admin operation it cannot execute. Do not fall back to `postgres`. The backup login is separate, has SELECT access only and may require BYPASSRLS to read complete RLS-protected backups; it must have no write/ownership/admin capabilities. Review PUBLIC and inherited grants. The backup utility independently rejects table write privileges.

### Manifest, credentials and approvals

After merging and validating a clean commit, prepare a compatibility JSON with `applicationVersion`, `runtime: "native-build"`, `ota: false`, a review identifier and `rollout` requirements. Supported requirements are `drain-workers`, `refresh-schema`, `upgrade-clients`, `provision-roles`, `redact-history`; the first two are mandatory. Generate an offline manifest using `node scripts/release/manifest.cjs <clean-checkout> <compatibility.json>`. Review the complete output and digest. It records format 1, exact source SHA, all ordered migration versions/files/hashes, both function names/source hashes, compatible application/runtime and validation/staging/approval requirements. Staging and production evidence are separate records linked by the immutable manifest digest, avoiding mutation of an already approved manifest.

Store the reviewed manifest in each environment secret `DOON_RELEASE_MANIFEST`. Store independent approval in `DOON_RELEASE_APPROVAL`; never commit it. It requires:

- `enabled`, `environment`, `sourceSha`, `manifestSha256`, `expiresAt`.
- Distinct staging/production `projectRef`/`productionProjectRef` and UUID `clusterIdentity`/`productionClusterIdentity`.
- Verified `isolationReview`, `authReview`, `syntheticAccountsOnly` (verification accounts), `egressContained`, `schedulerContained`, `recoveryVerified`, `compatibilityReviewed`, `gatewayJwtVerification` booleans; `recoveryEvidence` is a SHA-256 evidence identifier. These attestations are owner responsibilities, not facts inferred from flags.
- `applicationId`: `com.preshious11.doon.staging` or `com.preshious11.doon`; `externalDestinations: []`. This initial release mode permits no worker/provider traffic during deployment.
- `database`: direct `host`, integer `port`, `name`, separate `migrationRole`/`backupRole`, server leaf `fingerprint256`, optional approved `caFile`, and `migrationCredentialSha256`/`backupCredentialSha256` for the independently issued environment credentials. Keep credential fingerprints private too. Poolers, arbitrary connection strings, privileged-role defaults, TLS overrides and mismatched credentials are rejected.
- For production, `acceptance` must include `status: "passed"`, `evidenceSha256`, and passed results for `extensions`, `realtime`, `deviceFlows`, `schemaCache`, `recovery`. Independently review the underlying evidence before issuing approval.

Supply `DOON_DEPLOY_PASSWORD` and the least-privileged supported `SUPABASE_ACCESS_TOKEN` only as environment-scoped deployment secrets. Approval also requires `toolCredentialSha256` for that environment's CLI token. Tool configuration, token fingerprint and CLI version are checked before opening the deployment database. Provision a separate `DOON_BACKUP_PASSWORD` only for the private backup operation. Deployment jobs do not receive provider keys or backup credentials. The CLI subprocess receives only its deployment token and basic process environment; database/GitHub credentials are not inherited. Standard CA-chain validation, hostname validation and certificate pinning are required. Rotate pins through independent approval, never by observing and trusting an unexpected certificate.

### Deployment and recovery sequence

Both workflows are manual dispatches from main. Validation uses the latest main-push run for the exact source SHA, matches repository and workflow IDs, and accepts only the exact `edge`, `offline` and `postgres` job set from that run attempt. All must complete successfully. Set `validationWorkflowSha256` in the owner-managed approval to the digest of the raw Git blob for `validate.yml`. A workflow revision needs a new independent review and digest. The control code comes from the immutable dispatch commit. Candidate code is separately checked out and hash-verified. Each environment has a non-cancelling concurrency group and a database session advisory lock `(109,1)`.

Production also requires an Ed25519 attestation from an independent staging verifier. Provision the signing key outside GitHub Actions and outside the reach of repository code, PR actors and deployment-write principals. The verifier must authenticate the staging executor and observe the verified staging outcome through a trusted channel that is independent of GitHub deployment records and untrusted run artifacts. A signer and trusted observation channel are hosted prerequisites. Production approval carries `stagingSigner` with the PEM public key, SHA-256 of its SPKI DER encoding (`keySha256`), the exact staging workflow Git-blob SHA-256 (`workflowSha256`), project ref and cluster identity. It also carries `stagingAttestation`, with the UTF-8 JSON payload and detached signature encoded as separate base64url fields. Required claims are defined in `scripts/release/github.cjs`. They include the exact repository, staging workflow ID/revision, run/attempt, source SHA, manifest digest, staging identity, successful outcome and the target production run/attempt. Issue only after independent verification, with epoch millisecond timestamps and a lifetime of at most one hour. A rerun needs a fresh attestation. GitHub deployment statuses remain audit records.

Supply independent scheduler approval with the exact target `endpoint`, `containmentEvidenceSha256`, `invokerSha256`, and `jobsSha256`. Hash the LF-normalized output of `pg_get_functiondef` and the ordered cron job projection in `scripts/release/scheduler.cjs`. Provide `pending` entries in migration order, each binding its reviewed version and source hash to the expected invoker and cron hashes after that migration. Establish expected states in a disposable, externally contained rehearsal. The executor checks installed state before any migration, rejects known production destinations in pending staging SQL, and checks installed state in each transaction before commit and again before reporting success. Independently enforce egress containment for the whole window. This release path requires the configured DOON-105-style invoker to be installed already. Main's historical hardcoded invoker and a fresh replay of those hardcoded migrations cannot pass preflight. Bootstrap or transition requires a separately reviewed, contained plan. The historical SQL files retain their original hashes.

The executor also verifies the current running workflow's source/event/path and an approved review for the target environment in that run's review history. Missing permissions or unavailable review-history APIs block deployment. Only the approval run ID is recorded; raw review comments and account data are not copied to artifacts.

Before writing, the executor validates target identity, privileges, credential scope, expiry, recovery/compatibility approval and worker containment. It compares both the migration ledger and live migration-history statements, then applies pending migrations in order, one transaction per migration with a bounded lock timeout. Top-level transaction escape statements in migration files are rejected. Both `push-challenge` and `run-pipeline` deploy using pinned Supabase CLI 2.20.12 with JWT verification. PostgREST receives schema-cache reload notification. Verification checks complete migration history, required RPCs/extensions, stopped workers, active function versions and rejection of invalid authentication without executing provider requests.

Success records sanitized source/manifest hashes, workflow run IDs, function versions and coverage in GitHub deployment status and a 30-day evidence artifact. This is a contained backend deployment, not permission to restart production traffic. Functional schema-cache, real extension/Realtime, native-device and recovery results must be independently reviewed before production approval. After deployment, the owner must complete compatible application rollout and verify the intended endpoints/credentials before deliberately resuming jobs and releasing egress containment. Do not cancel an in-progress migration. GitHub runner outages can still interrupt work; inspect recorded migration history and deployment state before resuming.

On migration, Edge or verification failure, stop promotion and retain containment. Earlier committed migrations may remain, and one function may already have deployed. Inspect sanitized evidence and deploy a reviewed forward correction or a rehearsed compatible recovery release. Never automatically drop schemas, execute arbitrary down files, repair history or replay ambiguous external sends. Archive private recovery material separately from sanitized Actions artifacts.

### Application and pending-ticket integration

EAS `preview` explicitly selects the preview environment and staging app/backend; production selects the production environment. Provision nonsecret `DOON_STAGING_PROJECT_REF` and `DOON_PRODUCTION_PROJECT_REF` plus the correct public URL/anon-or-publishable key. Staging uses `com.preshious11.doon.staging` and `doon-staging`, preventing shared application storage/session identity. Provision matching Firebase configuration and Auth redirect allowlists. Existing development configuration and production identity remain unchanged; missing release backend configuration now fails the build. No builds or OTA publications run in these workflows.

DOON-105 requires coordinated database/Edge rollout, draining old invocations, explicit endpoint/bearer provisioning, reporting roles and historical redaction review. DOON-107 requires atomic preference RPC compatibility, older-client upgrades and schema-cache verification. DOON-108 requires terms-aware clients, legal/account recovery compatibility, content suppression checks and real Realtime acceptance (including existing subscriptions and DELETE events). Encode these requirements in the release compatibility review after merges; do not cherry-pick migrations without their application/functions or silently broaden grants. Main's hardcoded scheduler endpoint is a deployment blocker until corrected or safely superseded. DOON-109 does not deploy any of these unmerged branches.

### Local implementation verification

Against main `7940c610f8697a9ad81ff9aaa683c8c8d79bad3a`, the final offline suite has 288 passes and the same 10 failures (baseline: 266 passes, 10 failures). All 22 focused safeguards tests pass, including actual loopback TLS chain/hostname failures and mocked deployment failures. TypeScript, changed-file ESLint, workflow YAML parsing and whitespace checks pass. Repository-wide ESLint remains a required failure: main has 37 errors/5 warnings; the draft has 31 errors/4 warnings after hardening the four utilities. No unrelated lint failures were repaired.

The disposable network-none database replays all 136 migrations. Registered SQL coverage is 143 passed, two existing failures (`12_defense_in_depth.sql` case 1 and `25_signal_immutability.sql` case 3), and one unsupported real-Vault case. Inventory failures block a full pass. All 33 concurrency permutations pass (13 publication, 15 delivery, three ownership, two release/snapshot); the ownership SQL fixture passes. This is not the full DOON-106 restricted-runner or real Supabase extension acceptance. Native Deno is unavailable locally; its pinned CI check is not claimed as locally verified. Hosted GitHub API/approval behavior, Supabase CLI contract, independent infrastructure isolation, private archive restore rehearsal and EAS/device acceptance must be verified before enabling deployment. No hosted deployment or live provider call occurred.
