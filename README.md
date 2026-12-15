# Doon

Doon is an Expo application for trading signals, market observations, news and education. PostgreSQL owns publication, account isolation and signal lifecycle decisions. This guide describes the integrated candidate.

- `src/` holds the application and generated database types.
- `supabase/` holds migrations, Edge Functions, validation and SQL fixtures.
- `scripts/ci/` and `.github/workflows/` contain validation entry points.

Use Node.js 22.14.0, npm, Git and Docker with Linux containers. Copy `.env.example` to `.env.local` and use an approved development backend and public client key. Provide both values before starting the application. A development build is needed for native push testing.

```sh
npm ci --ignore-scripts
npm start
npm test
npx --no-install tsc --noEmit --pretty false
npx --no-install eslint .
npx --yes deno@2.9.9 check --frozen supabase/functions/run-pipeline/index.ts supabase/functions/push-challenge/index.ts
```

Pull the three digest-pinned images in the [validation workflow](.github/workflows/validate.yml). Run `node scripts/ci/postgres.cjs` for migration replay, type drift, SQL fixtures, isolation suites and genuine Vault. Run `node scripts/ci/postgres.cjs --write-types` to regenerate types from a fresh replay. These commands use synthetic local state.

Branch from the agreed integration target and submit a reviewed PR with local and required CI evidence. Both deployment workflows and the direct hosted deployment CLI remain disabled.

See [architecture](Docs/ARCHITECTURE.md), [configuration](Docs/ENVIRONMENT.md), [database validation](supabase/dev/database-validation.md), [operations](Docs/RUNBOOK.md), [launch gates](Docs/LAUNCH_GATES.md) and [release evidence](Docs/RELEASE_REPORT.md).
