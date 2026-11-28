# How database changes are made

Every change to the hosted database is a file in `supabase/migrations/`, applied through the migration history. Nothing is changed by hand in production.

## The rule
1. Write the change as a new file: `supabase/migrations/<14-digit version>_<name>.sql`. The version must be unique and later than every existing one.
2. Test it on an empty database: `node supabase/dev/replay.js`. It rebuilds the whole schema from the files and runs `npm run test:db` against the result.
3. Check production against the rebuilt copy: `node supabase/dev/replay.js --keep`, then `node supabase/dev/compare.js <database name it prints>`. It must say "No differences" after the change is applied.
4. See what is pending: `npx supabase db push --dry-run --db-url <pooler url>`. It lists the files that are not in `supabase_migrations.schema_migrations`.
5. Apply with the same tool, without `--dry-run`. It runs each pending file and writes its history row.
6. Never edit a file that has been applied. Add a new one.

## Not allowed
- Running SQL by hand in the dashboard or from a script against production. If an emergency fix is unavoidable, write the matching migration file the same day and record it in the history table, then run the compare tool.
- Reusing a version number.

## History
Until 28 Nov 2026 some migrations were run directly and had no history row. They were checked against a rebuilt database (compare tool: no differences) and their rows were inserted without running them. From then on the history table and the files match one to one.

## Things that live outside migrations
- Secrets in the Vault (`service_role_key`, `twelvedata_api_key`) are stored by hand in the hosted project. The Vault checks in `16_security.sql` skip on a rebuilt database for this reason.
- Live data written by workers (prices, candles, signals) is not seeded. The replay tool seeds one price row per asset so the tests have something to work on.
- Edge Function code lives in `supabase/functions` and is deployed with `supabase functions deploy`.
