# Environment

Keep credential files untracked and use only approved development endpoints for local app work.

| Variable | Context | Requirement |
| --- | --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_KEY` | Expo | Required for backend features. Use a public or anon key. |
| `EXPO_PUBLIC_SHOW_SAMPLES` | Expo development | Optional. `1` enables development sample presentation. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Privileged Edge | Required by both functions. |
| `CRON_SECRET` | Pipeline Edge | Required scheduler bearer. |
| `ALLOWED_ORIGIN` | Pipeline Edge | Optional CORS origin. Defaults to `null`. |
| `FINNHUB_API_KEY` | Pipeline Edge | Optional quote adapter credential. |
| `GEMINI_API_KEY`, `AI_API_KEY`, `GEMINI_MODEL` | Pipeline Edge | Optional credential, fallback credential variable and model override. |
| `EXPO_ACCESS_TOKEN` | Push challenge Edge | Optional Expo access token for secured push. |
| `BASE_SHA` | CI inventory | Comparison revision for migration history validation. |
| `DOON_STAGING_PROJECT_REF`, `DOON_PRODUCTION_PROJECT_REF` | EAS release builds | Scoped project identity for the respective environment. |

The [validation workflow](../.github/workflows/validate.yml) pins disposable images and the local harness provisions synthetic credentials. The [database validation guide](../supabase/dev/database-validation.md) documents separately approved TLS targets, roles and variables. Operator and release secrets and attestation settings belong to the [runbook](RUNBOOK.md). Keep them outside Expo and PR jobs. PostgreSQL provider credentials such as `twelvedata_api_key` are Vault entries, provisioned separately from Edge variables.

| Setting | Context | Requirement |
| --- | --- | --- |
| `DOON_APP_ENV` | EAS application build | Selects the approved staging or production identity. Defaults to development. |
| `DOON_MONITOR_HOST`, `DOON_MONITOR_PORT`, `DOON_MONITOR_DATABASE`, `DOON_MONITOR_PASSWORD` | Operator monitoring | Required named TLS endpoint and restricted login credentials. |
| `DOON_MONITOR_CA_FILE` | Operator monitoring | Optional owner-approved private CA. |
| `DOON_RELEASE_MANIFEST`, `DOON_RELEASE_APPROVAL` | Release | Owner-reviewed candidate and scoped authorization for future enabled workflows. |
| `DOON_DEPLOY_PASSWORD`, `SUPABASE_ACCESS_TOKEN` | Release | Protected environment-only deployment credentials. |
| `DOON_BACKUP_PASSWORD`, `DOON_RESTORE_MANIFEST_SHA256` | Recovery | Private backup credential and separately recorded archive manifest digest. |
