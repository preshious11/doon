# Integrated candidate architecture

This describes the local candidate. Merge, hosted acceptance and deployment have separate approval requirements.

```mermaid
flowchart TD
  Provider[Market providers] --> Ingest[Scheduled ingestion and Edge pipeline]
  Vault[Vault] --> Ingest
  Leases[Execution leases and scheduler health] --> Ingest
  Ingest --> Store[Validate and store observations]
  Store --> Gate[Atomic publication and outcome evaluation]
  Gate --> Data[PostgreSQL tables and lifecycle events]
  Data --> RLS[RLS and caller-scoped RPCs]
  RLS --> App[Expo and protected Realtime]
  Data --> Push[Eligible push delivery and receipts]
```

Supabase Auth establishes identity. RLS and restricted RPCs enforce account isolation and current terms. The app rejects updates from stale account and terms generations. Preference changes are transactional and revision-checked. Push enrollment proves installation ownership and binds it to the current account generation. Delivery and receipt evidence supports retries and revocation.

Validated observation time drives freshness, independent of receipt and storage. Publication locks candidates and checks data and risk limits before committing signals and events. Outcomes require continuous verified evidence through the original cutoff. Unresolved signals retain active risk and stay out of closed-result statistics. Restricted operators can diagnose missing evidence.

Pipeline leases fence stale executions and distinguish stage from transport outcomes. Bounded retention preserves unresolved responses and notification evidence. Vault holds database-managed secrets. Backup and restore verification check approved identity, TLS and archive integrity.

Migrations own the schema and authorization. `src/lib/database.generated.ts` captures the public schema wire contract. The mobile client narrows its RPC surface and validates consumed JSON. Type availability does not grant execution. See the [runbook](RUNBOOK.md) and [launch gates](LAUNCH_GATES.md).

Owner decisions remain open on overnight stock/index publication, partial-interval settlement, non-crypto daily close semantics, instrument-specific holidays and trading breaks, a verified crypto live-trade source, missed-first-poll availability, permanently unresolved history, supported app and operator RPC surfaces, and coordinated database, Edge and app rollout.
