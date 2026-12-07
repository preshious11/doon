# Safe database validation

Use Node.js 20.3 or later and a dedicated non-production PostgreSQL 15+ cluster with synthetic data. Both commands use verified TLS, including on loopback. A disposable cluster needs a TLS certificate for its configured DNS name. Plaintext, production credentials, and shared Supabase poolers are outside the validation contract. Use the JavaScript `pg` driver.

## Final review and acceptance status

DOON-106 is ready for draft review. Full sign-off and merge readiness remain blocked by the open acceptance conditions below.

The SQL runner and migration replay share an explicit owner-approved target, verify TLS and database identity, and use separate lifecycle, migration and fixture roles. Replay locks the scratch name, records its OID and owner, and verifies both during retirement. The runner verifies the fixture inventory before case execution and accounts for rollback, command completion and unsupported dependencies.

| Evidence | Result |
| --- | --- |
| Repository offline checks | 258 tests and 73 JavaScript syntax checks passed. |
| External temporary harness | 46 offline tests and six JavaScript syntax checks passed. |
| Isolated local PostgreSQL authorization | All ten live authorization controls passed. |
| SQL fixture suite | 39 files discovered. All 166 cases executed per full run. 160 passed, five failed in SQL and one required the real Supabase Vault extension. |
| Batch 7 lifecycle | Scenario 1 (concurrent replay) and 2a–2d (interruption before creation, after creation, during migration and during fixtures) passed with baseline catalog restoration. |
| Owner recovery | The owner removed the retained scratch database, verified all four original catalog fingerprints, independently confirmed exactly four original databases, preserved the failed journal and lease, and cleared the credential environment. |

Scenario 2e failed before the retirement-commit checkpoint. The temporary supervisor rejected the normal fixture child's reservation. Recovery restored the lab; interruption after a committed retirement still needs live verification. Scenarios 3 (active sessions), 4a (database replacement), 4b (owner mismatch), 4c (advisory lock contention) and 5 (final catalog comparison after the full sequence) remain unexecuted.

The five outstanding SQL failures are `12_defense_in_depth.sql` case 1 (`P0001`), `15_quality_gates.sql` case 6, `25_signal_immutability.sql` cases 3 and 6, and `32_closed_signal_and_first_candle.sql` case 1 (the latter four returned `42501`). The unsupported case is `16_security.sql` case 3. Keep DOON-113, DOON-114 and DOON-115 as separate application follow-ups. Resolve or obtain an explicit owner disposition for the failing cases, verify Vault on a suitable isolated Supabase target, and complete the outstanding lifecycle checks before full acceptance. Hosted Supabase integration remains unverified.

## Owner provisioning

1. Supply an approval JSON file through an owner-managed, read-only location outside the checkout. Keep its directory, any optional CA file, and the endpoint under the owner's control. Give operators the file path and validation credentials through separate channels. The file contains public trust and identity configuration, without passwords. A caller-controlled substitute file defeats independent endpoint authorization.
2. Populate the file using the following shape. Replace every example value. The fingerprint is the SHA-256 fingerprint of the exact server leaf certificate, with uppercase colon-separated bytes. Obtain it through a trusted provisioning channel. Update the approval when the certificate rotates. Omit `caFile` for Node's default CA trust or supply an absolute path to the owner-approved PEM bundle.

```json
{
  "host": "database.validation.example",
  "port": 5432,
  "fixtureRole": "doon_fixture",
  "replayRole": "doon_replay",
  "migrationRole": "doon_migrations",
  "markerOwner": "doon_validation_owner",
  "identity": "ccdb1984-fc99-47c0-989b-91c041122e14",
  "fingerprint256": "AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA:AA",
  "caFile": "/owner-managed/validation-ca.pem"
}
```

3. Create a separate `doon_validation_admin` database owned by the dedicated `NOLOGIN` marker owner. Set its database comment to `doon-validation:<identity>` through the provisioning role. Grant the replay login `CONNECT` on this database. The fixture login reads the shared database catalog from its own target and needs no connection to the admin database.
4. Provision three separate login roles with distinct passwords. Avoid role-specific startup overrides. Keep their credentials exclusive to this isolated cluster and restrict network authentication and `CONNECT` outside their designated databases. Revoke `PUBLIC` access on the admin database and provide `CONNECT` to the replay role. Coordinate out-of-band lifecycle operations with active runs.

   | Role | Required access |
   |---|---|
   | Replay lifecycle | Owns scratch databases and has `CREATEDB`. Has no parent role memberships or `BYPASSRLS`. Its scratch session configures ACLs without running migrations or creating application objects. |
   | Migration owner | Connects only to scratch databases authorized for migrations. Receives database `CREATE` and `CREATE` on `public` in that scratch database, and owns the stand-ins and migration-created objects. Has no database ownership, `CREATEDB`, `BYPASSRLS`, or parent role memberships. |
   | Fixture | Has `BYPASSRLS` for synthetic fixture writes before switching to `authenticated`. Receives object-level grants for the SQL suite. Can create helper functions in `doon_fixture_helpers`. Has no database ownership, database `CREATE` or `TEMP`, or `CREATE` in application schemas. |
   | `authenticated` | `NOLOGIN`, ordinary app RLS permissions, and no role memberships. The fixture login's only membership is in this role, with permission to `SET ROLE`, without inherited privileges or an admin option. On PostgreSQL 15 use a `NOINHERIT` fixture login. On PostgreSQL 16+ configure the membership with `SET TRUE`, `INHERIT FALSE`, and `ADMIN FALSE`. |
   | Marker owner | Separate `NOLOGIN` owner of `doon_validation_admin`. Provisioning controls its comment. Neither replay, migration nor fixture has membership in this role. |

   The three logins and `authenticated` must lack `SUPERUSER`, `CREATEROLE`, and `REPLICATION`. Provision `anon` and `service_role` independently for migration grants and SQL permission assertions. Use PostgreSQL's standard `template0` with `public` owned by `pg_database_owner` and make the trusted `pgcrypto` and `uuid-ossp` extensions available. The fixture connection checks effective schema and database access and proves it can switch to `authenticated` before running cases.
5. Prefer a retained successful replay for standalone tests. An owner-prepared standing database must match the same role, ownership and ACL contract. Rebuild old validation databases under fresh names if they contain lifecycle-owned migration objects. Verify the original database's identity before removing it through the owner workflow.

## Developer commands

- Set `DOON_TEST_DB_APPROVAL_FILE` to the owner-supplied JSON path and `DOON_TEST_DB_PASSWORD` to the fixture password. Set `DOON_TEST_DB_NAME=doon_test` or the exact retained replay name for `npm run test:db`.
- For `node supabase/dev/replay.js`, additionally supply `DOON_TEST_DB_REPLAY_PASSWORD` and `DOON_TEST_DB_MIGRATION_PASSWORD` and unset `DOON_TEST_DB_NAME` for automatic naming. Replay uses a fresh random name unless `--name` is supplied. A named run requires an unused name and, if `DOON_TEST_DB_NAME` is present, it must match. Use `--keep` to retain a successful database. For example, use `node supabase/dev/replay.js --name doon_test --keep` only when that name is unused.
- Remove legacy `DOON_DB`, Stage 1 endpoint or mode variables, and ambient connection overrides such as `PGHOST` and `PGSSLMODE`. Production `SUPABASE_DB_*` settings are ignored. The fixture child receives only the approval path, fixture password and scratch name, with the expected database OID passed separately.
- The standalone suite emits progress and coverage totals on stdout and structured failures on stderr. Use the one-based case number to locate the corresponding `-- test:` case.

## Approved scratch fixture grants

Replay applies these grants to the configured fixture login after verifying the newly created scratch database identity and migration ownership. The migration login issues the grants before the fixture login receives database `CONNECT`.

| Object | Privilege | Fixture dependency |
| --- | --- | --- |
| `public.us_market_holidays` | `SELECT (day)` | The direct invoker call to `market_open_at` filters by holiday date. |
| `public.us_market_early_closes` | `SELECT (day, close_time)` | The same call filters by date and reads the early close time. |
| `public.build_candidate_facts(public.signal_candidates)` | `EXECUTE` | The installed invoker trigger calls this routine on direct fixture candidate inserts to generate real facts. |
| `public.timeframe_label(public.timeframe)` | `EXECUTE` | The facts builder calls this helper to format the timeframe. |
| `public.signal_override_open()` | `EXECUTE` | Invoker triggers call this predicate on guarded signal updates and signal or signal-event deletes. |

Replay verifies the effective column grants, rejects table-wide or other user-column calendar reads for the fixture login, and checks effective execution on each exact routine signature. It checks that `anon` and `authenticated` lack effective calendar reads and routine execution, including inherited access. For the override predicate it also checks the `PUBLIC` ACL directly, including the default ACL when the catalog ACL is null. The fixture runner repeats the checks before running cases. Batch 3 approval covers execution of the predicate by the configured fixture login in the identity-verified scratch database. Database `TEMP` is outside that approval.

### Signal guard source review

`20261130000100_signal_immutability.sql` creates a stable, zero-argument, invoker SQL function with no function-local search path. Its body reads the built-in `current_setting` and `current_user` and returns a boolean. It reads no application tables and performs no writes. The migration revokes execution from `PUBLIC`, `anon` and `authenticated`. The scratch migration login creates and owns the function, and the existing grant list before Batch 3 omits it. Replay checks the exact function's migration ownership, invoker mode and absence of function-local settings before the grant.

`guard_signal_levels()` calls the predicate when protected fields change. `guard_signal_delete()` calls it for row deletes on `signals` and `signal_events`. `20261203000300_closed_signal_guard.sql` adds the call from `guard_closed_signal()` for protected changes on terminal signals. The truncate guard raises independently. The invoker trigger functions resolve the unqualified predicate through the executing session's search path. The runner uses `pg_catalog, public, extensions, pg_temp` for every case. Fixture helper definitions and calls explicitly name `doon_fixture_helpers`. The privilege check rejects effective CREATE in application schemas for the fixture and app roles, database CREATE or TEMP for those roles, and a temporary namespace already assigned to the session.

The predicate requires both `doon.audited_override = 'on'` and `current_user = 'postgres'`. The fixture can set the transaction-local GUC, while the role checks restrict it to its own login and switching to `authenticated`. Invoker execution preserves that identity. The audited change, delete and result-correction routines run as their definer and set the GUC themselves. The active result-correction body comes from `20261203001300_result_corrections.sql`. Their restricted scratch owner still fails the hardcoded identity condition. The source confirms the missing fixture grant. The 16 existing `42501` records do not identify the first failing statement or establish how many cases this grant will fix. DOON-113 and DOON-114 remain separate proposed application-security tickets.

### Batch 3 authorization control procedure

The dedicated driver uses replay's existing fixture callback. From the repository root, after independent approval and with the owner-approved validation environment loaded in the current PowerShell session, run:

```powershell
Remove-Item Env:DOON_TEST_DB_NAME -ErrorAction SilentlyContinue
node .\supabase\dev\verify-batch3.js
```

The driver accepts no flags. Replay generates the scratch name and owns its lifecycle. The driver compares the ordered database catalog rows and comments before replay and after cleanup using verified lifecycle connections. Each family of controls uses a fresh, identity-verified fixture session. The effective schema checks exclude fixture and app-role creation in the trusted schemas, check that the session has no temporary namespace, and verify that the migration login lacks `TEMP`. The control path is `pg_catalog, public, extensions, pg_temp` and omits the writable helper schema. A control, rollback, or probe-session close failure prevents the standard fixture suite from starting. The driver runs the unchanged suite through the normal callback once all controls finish and close.

The driver emits fixed check IDs, status, and validated PostgreSQL SQLSTATE where available. It uses English server diagnostics and exact PL/pgSQL frames for negative-control classification. It fails closed on a localization or context mismatch. Replay and fixture-child details are suppressed in this driver. The standard replay command remains available for sanitized per-fixture diagnostics in a separately approved run. An uncertain cleanup appears as a replay or catalog failure. The database owner can reconcile the catalog on the isolated cluster. Concurrent database catalog changes can also fail the comparison.

The existing fixture callback starts after the grant and fixture `CONNECT`. It can verify the post-grant ACL and installed owner and mode. Observing the pre-grant ACL requires a separate pre-grant catalog check.

The controls use the following rollback-only probes.

| Diagnostic ID | Expected behavior |
| --- | --- |
| `fixture_predicate_off`, `fixture_predicate_on` | The schema-qualified predicate returns one false value with the transaction-local override off and on. |
| `permitted_update` | A synthetic active signal changes to `tp1_hit` with `highest_tp = 1`. The update returns exactly one row. |
| `levels_guard_off`, `levels_guard_on` | Changing the same signal's entry from 100 to 101 reaches the levels guard and fails with its expected rejection and `42501`. After each savepoint rollback the complete signal row matches its previous state and no audit row exists. |
| `authenticated_acl`, `anon_acl` | Both roles lack effective execution of the predicate and audited routines, audit reads, and signal updates/deletes. Under `SET LOCAL ROLE authenticated` the genuine predicate call also produces the expected function ACL denial. The fixture login checks `anon` by name because it has membership only in `authenticated`. |
| `audited_change_guard`, `audited_delete_guard`, `audited_result_guard` | Each routine has the expected definer owner, search path and execution permissions. A stop-loss change, a delete of a signal without dependent events, and a terminal signal's close-note change reach their respective guards. Each denial must include the guard and audited routine frames. The row and empty audit result survive savepoint rollback. |

The driver also checks that synthetic rows and their audit records are absent after each enclosing transaction rolls back. To attribute a baseline first denial to the helper ACL, conduct a separately reviewed pre-Batch-3 replay in a fresh scratch database. Observe the pre-grant ACL and classify the first driver error in memory before discarding raw fields. A post-grant replay or a change in fixture failure count cannot establish the first baseline denial.

## Fixture diagnostics

Each diagnostic is one compact JSON object followed by LF. Case numbers are one-based and bounded by the reviewed manifest. A stream can report each phase/file/case combination once, even when two records have different SQLSTATE values.

| Phases | Required fields besides `phase` | Optional fields |
| --- | --- | --- |
| `configuration`, `fixture_discovery`, `operator_interruption` | None | None |
| `fixture_read` | `file` | None |
| `connection`, `identity_verification`, `ownership_verification`, `privilege_verification`, `role_switching`, `assertion_setup`, `session_shutdown` | None | `sqlstate` |
| `case_begin`, `search_path`, `fixture_sql`, `rollback` | `file`, `case` | `sqlstate` |
| `fixture_unsupported` | `file`, `case`, `dependency` | None |
| `fixture_coverage` | `discoveredFiles`, `discoveredCases`, `executedCases`, `passedCases`, `failedCases`, `unexecutedCases` | None |

The runner emits SQLSTATE only for a PostgreSQL driver error. It must contain five uppercase alphanumeric characters outside success class `00`. For example:

```json
{"phase":"fixture_sql","file":"25_signal_immutability.sql","case":2,"sqlstate":"42501"}
```

The stable identity of a case is its fixture basename and unique `-- test: ` title. The manifest records each file's case count and the SHA-256 fingerprint of its ordered titles and SQL, with line endings normalized. Discovery checks the entire inventory before submitting fixture SQL. It also rejects duplicate executable bodies, ignoring formatting and comments outside quoted content. There are no duplicate-body exceptions in the current inventory.

When intentionally changing a fixture, review the SQL diff and compare the case titles before and after. From the repository root, calculate the proposed count and fingerprint for the affected file and update its entry in `supabase/tests/fixture-manifest.json` in the same change. Review the manifest diff alongside the SQL diff. For example, to calculate the entry for file 16:

```powershell
node -e "const x=require('./supabase/dev/fixture-integrity'); const c=x.scanFixture(require('node:fs').readFileSync('supabase/tests/16_security.sql','utf8')); console.log(JSON.stringify([c.length,x.fixtureFingerprint(c)]))"
```

Execution reads the checked-in manifest. If the Vault case moves or its title changes, review and update its diagnostic identity in `supabase/dev/fixture-diagnostics.js` as well. The scanner checks source structure and transaction boundaries for reviewed fixtures. PostgreSQL checks SQL syntax and semantics when executing each case.

The summary counts a case as executed when its SQL has been submitted. Passing requires PostgreSQL command completion, successful rollback, and full assertion coverage. The Vault fixture and runner independently check that the installed `supabase_vault` extension owns `vault.decrypted_secrets` as a member, using the same repeatable-read snapshot. The fixture evaluates the two secret-existence assertions only with that capability. If the portable assertions complete and the capability is absent, the runner emits `fixture_unsupported` with the allowlisted dependency `supabase_vault`. The case counts as executed and failed. A portable assertion failure is reported as `fixture_sql`. Neither result depends on server notices.

Replay discards child stdout and captures up to 16 KiB of child stderr. It checks that the last record is the coverage summary and that case failures, terminal diagnostics, totals, and the exit status agree. A successful exit requires complete passing coverage matching the reviewed inventory. Malformed, incomplete, contradictory, or oversized streams are rejected as a whole. Startup failure, shutdown failure, handled interruption, signal termination, and deadline expiration have distinct diagnostic evidence. The current 166-case failure stream with one SQLSTATE per case fits the cap.

SQLSTATE identifies an error condition and may be absent for local failures, failed checks, or timeouts. It does not identify the exact failing statement or prove the underlying cause. Records omit server messages, details, notices, SQL text, environment values, credentials, and stack traces.

## Proposed DOON-114 application-security issue requiring owner approval

Review the audited signal override under a dedicated migration owner. `signal_override_open()` requires both the transaction-local audited override and `current_user = 'postgres'`. In an isolated replay, the audited security-definer routines are owned by the restricted migration login, so their writes can fail to pass the guard even when they set the override. This source-level incompatibility is a candidate for the fixture failure. Review the authorized definer identity and bypass boundaries with the application-security owner before proposing an application change.

## Proposed DOON-115 — Restore caller security on `public.signal_stats`

`20261126010000_defense_in_depth_hardening.sql` set `security_invoker = true` on the original view. `20261127000050_user_stats_chart_symbols_cleanup.sql` renamed that object to `signal_stats_global` and created a new per-user `signal_stats` without the option. `20261203000600_signal_provenance.sql` replaced the per-user query without restoring it. Fixture 12 preserves the original caller-security requirement.

The current definition relies on view-owner privileges for its underlying relations, which can bypass RLS when the view owner also owns those relations or has `BYPASSRLS`. The query uses `auth.uid()` to select the caller's profile and markets and filters signal publication by the caller's join date. It returns aggregates from closed, non-sample pipeline signals. Source review confirms the missing option. Hosted ownership, role memberships, effective grants, and runtime cross-user exposure remain unverified.

Propose an owner-reviewed application migration to restore `security_invoker = true` on `public.signal_stats` while preserving its aggregate definition and existing API permissions. Acceptance criteria:

- The effective view option is enabled in both a clean replay and an upgraded validation database. Record the view and underlying relation owners and effective role permissions.
- Two authenticated synthetic callers with different markets and join dates receive only their expected aggregates. A caller without a matching profile or market preference cannot inherit another caller's scope. Existing closed-signal, provenance, and sample filters remain effective.
- `authenticated` retains the required view read access through invoker permissions. `anon` and `PUBLIC` lack effective access. Validation confirms that the change does not require broadening grants or relaxing RLS.
- File 12 passes its original view assertion, and the authenticated statistics flow passes under the restricted replay roles.

## Interruption and recovery

Handled signals request shutdown. The fixture session closes rather than waiting for a queued rollback. PostgreSQL rolls back an open transaction after disconnect. The standalone fixture runner emits `operator_interruption` and exits 130. Replay emits `Replay interrupted.` after cleanup and returns 130 for a handled operator signal or a fixture child exit of 130, including runs started with `--keep`. Replay accepts the child's interruption record only with exit 130. Signal termination without a handled exit and deadline expiration retain their distinct labels.

The fixture subprocess has a ten-minute deadline and a three-second termination grace period before forced process termination is requested. Replay normally keeps its verified control session for cleanup. A successful run with `--keep` commits retention only after the control session has closed successfully and the final synchronous interruption check has passed. An interruption or failed close while retention is pending cancels retention and triggers cleanup through a new control session. That connection repeats TLS and certificate pinning, verifies the original control database OID, marker and role boundaries, and reacquires the scratch-name advisory lock. Cleanup checks the original scratch OID and owner before retirement and again before dropping the retired database.

Replay never force-drops databases or terminates other database sessions. If it cannot confirm safe cleanup, it emits the fixed owner-review message with the scratch and retirement names. A handled interruption before completion preserves exit 130, including when cleanup is uncertain. A shutdown or cleanup failure without an interruption returns 1.

Abrupt termination, lost connections, or an ambiguous database creation or cleanup outcome can leave a scratch or retired database. Before removing one, the provisioning owner must verify its identity and that no run owns it. PostgreSQL drops by name, so the final retirement namespace must stay under the exclusive control of these tools and the coordinated provisioning owner. Replay uses stand-ins for Supabase services. Live TLS, PostgreSQL permissions and real platform integration require separate isolated verification.
