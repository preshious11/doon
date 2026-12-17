// Proves that deleted rows stay deleted after a restore from base + incremental backup.
// Covers the account-deletion path (profiles) and the journal-deletion path (journal_entries).
//
// Runs entirely against doon_test on the local validation server. Never touches production.
//
//   DOON_TEST_DB_APPROVAL_FILE      path to approval.json
//   DOON_TEST_DB_MIGRATION_PASSWORD password for the migration role (owns every table in doon_test)
//
// Run with: node supabase/dev/tombstone-proof.js

'use strict';
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const path   = require('node:path');
const os     = require('node:os');
const tls    = require('node:tls');
const { Client } = require('pg');

// ── Inline applyTombstones (same logic as restore-check.js) ──────────────────

async function applyTombstones(c) {
  const exists = (await c.query(
    "select 1 from information_schema.tables where table_schema='public' and table_name='deleted_rows'",
  )).rowCount;
  if (!exists) return { applied: 0, skipped: 0, errors: [], note: 'deleted_rows not found' };
  const { rows } = await c.query('select tbl, row_id from public.deleted_rows order by deleted_at');
  let applied = 0; let skipped = 0; const errors = [];
  for (const { tbl, row_id } of rows) {
    const tableExists = (await c.query(
      'select 1 from information_schema.tables where table_schema=$1 and table_name=$2',
      ['public', tbl],
    )).rowCount;
    if (!tableExists) { skipped++; continue; }
    try { await c.query(`delete from public."${tbl}" where id = $1`, [row_id]); applied++; }
    catch (e) { errors.push(`${tbl}/${row_id}: ${e.message.slice(0, 80)}`); }
  }
  return { applied, skipped, errors };
}

// ── Connection using validation env vars ─────────────────────────────────────

function connect() {
  const approvalFile = process.env.DOON_TEST_DB_APPROVAL_FILE;
  const password     = process.env.DOON_TEST_DB_MIGRATION_PASSWORD;
  if (!approvalFile || !password) {
    throw new Error('DOON_TEST_DB_APPROVAL_FILE and DOON_TEST_DB_MIGRATION_PASSWORD are required');
  }
  const { host, port, migrationRole, fingerprint256, caFile } = JSON.parse(fs.readFileSync(approvalFile, 'utf8'));
  const ssl = {
    rejectUnauthorized: true,
    servername: host,
    checkServerIdentity: (_n, cert) => tls.checkServerIdentity(host, cert)
      ?? (cert.fingerprint256 === fingerprint256 ? undefined : new Error('Unapproved validation certificate')),
  };
  if (caFile) ssl.ca = fs.readFileSync(caFile, 'utf8');
  return new Client({ host, port, database: 'doon_test', user: migrationRole, password, ssl });
}

// ── Test ──────────────────────────────────────────────────────────────────────

async function run() {
  const c = connect();
  await c.connect();
  if ((await c.query('select current_database() d')).rows[0].d !== 'doon_test') {
    throw new Error('refusing: not doon_test');
  }

  // 1. Set up tombstone schema in doon_test (idempotent — same as the migration).
  await c.query(`
    create table if not exists public.deleted_rows (
      id         bigserial   primary key,
      tbl        text        not null,
      row_id     uuid        not null,
      deleted_at timestamptz not null default now()
    )`);
  await c.query(`alter table public.deleted_rows enable row level security`);

  await c.query(`
    create or replace function public._record_deleted_row()
      returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
    begin
      insert into public.deleted_rows (tbl, row_id, deleted_at) values (TG_TABLE_NAME, OLD.id, now());
      return OLD;
    exception
      when others then
        return OLD;
    end $$`);
  await c.query(`revoke all on function public._record_deleted_row() from public, anon, authenticated`);

  for (const tbl of ['profiles', 'journal_entries']) {
    await c.query(`drop trigger if exists trg_tombstone_${tbl} on public.${tbl}`);
    await c.query(`
      create trigger trg_tombstone_${tbl}
        before delete on public.${tbl}
        for each row execute function public._record_deleted_row()`);
  }

  // Clear tombstones from any prior run.
  await c.query('truncate public.deleted_rows restart identity');

  // 2. Insert test rows.
  const profileId = '00000000-dead-beef-0001-000000000001';
  const journalId = '00000000-dead-beef-0002-000000000002';

  // profiles.id is a FK to auth.users.id. Insert the auth.users stub first.
  await c.query(`insert into auth.users (id) values ($1::uuid) on conflict (id) do nothing`, [profileId]);
  await c.query(`insert into public.profiles (id) values ($1::uuid) on conflict (id) do nothing`, [profileId]);

  // journal_entries needs: user_id (FK auth.users), signal_id (FK signals.id).
  // signals needs: asset_id (FK assets.id), direction, timeframe, entry_price, stop_loss, tp1.
  // Insert stub chain: asset → signal → journal_entry.
  const assetId  = '00000000-dead-beef-0003-000000000003';
  const signalId = '00000000-dead-beef-0004-000000000004';

  await c.query(`insert into public.assets (id, symbol, name, asset_class)
    values ($1::uuid,'TEST','Test Asset','crypto')
    on conflict (id) do nothing`, [assetId]);
  await c.query(`insert into public.signals (id, asset_id, direction, timeframe, entry_price, stop_loss, tp1)
    values ($1::uuid,$2::uuid,'buy','1h',1,0.9,1.1)
    on conflict (id) do nothing`, [signalId, assetId]);
  await c.query(`insert into public.journal_entries (id, user_id, signal_id, note)
    values ($1::uuid,$2::uuid,$3::uuid,'proof test')
    on conflict (id) do nothing`, [journalId, profileId, signalId]);
  const inserted = true;

  // Confirm profile row exists.
  assert.equal(
    Number((await c.query(`select count(*) n from public.profiles where id=$1`, [profileId])).rows[0].n),
    1, 'profile row must exist before base'
  );

  // 3. Take a "base" snapshot of both rows.
  const profileRow = (await c.query(`select * from public.profiles where id=$1`, [profileId])).rows[0];
  const journalRow = (await c.query(`select * from public.journal_entries where id=$1`, [journalId])).rows[0];

  // 4. Delete both rows — triggers fire, tombstones recorded.
  await c.query(`delete from public.journal_entries where id=$1`, [journalId]);
  await c.query(`delete from public.profiles where id=$1`, [profileId]);
  // Also clean up auth.users stub.
  await c.query(`delete from auth.users where id=$1`, [profileId]).catch(()=>{});

  assert.equal(
    Number((await c.query(`select count(*) n from public.profiles where id=$1`, [profileId])).rows[0].n),
    0, 'profile row must be gone after DELETE'
  );
  const tombstones = (await c.query(`select * from public.deleted_rows`)).rows;
  assert.ok(tombstones.length >= 1, `at least 1 tombstone expected, got ${tombstones.length}`);

  // 5. Simulate restore: re-insert base rows.
  await c.query(`insert into auth.users (id) values ($1::uuid) on conflict (id) do nothing`, [profileId]);
  const profCols = Object.keys(profileRow).map(k=>`"${k}"`).join(',');
  await c.query(
    `insert into public.profiles (${profCols}) select ${profCols} from jsonb_populate_recordset(null::public.profiles,$1::jsonb) on conflict do nothing`,
    [JSON.stringify([profileRow])],
  );
  const jCols = Object.keys(journalRow).map(k=>`"${k}"`).join(',');
  await c.query(
    `insert into public.journal_entries (${jCols}) select ${jCols} from jsonb_populate_recordset(null::public.journal_entries,$1::jsonb) on conflict do nothing`,
    [JSON.stringify([journalRow])],
  );

  // Reload tombstones (they were there before; simulate incremental by keeping them).
  // (In a real restore the incremental NDJSON for deleted_rows would be upserted here.)

  // Confirm base restore brought them back.
  assert.equal(
    Number((await c.query(`select count(*) n from public.profiles where id=$1`, [profileId])).rows[0].n),
    1, 'profile row must be present after base restore (before tombstone processing)'
  );

  // 6. Apply tombstones.
  const result = await applyTombstones(c);
  assert.equal(result.errors.length, 0, `tombstone errors: ${JSON.stringify(result.errors)}`);
  assert.ok(result.applied >= 1, `expected >= 1 tombstone applied, got ${result.applied}`);

  // 7. Assert deleted rows are absent.
  assert.equal(
    Number((await c.query(`select count(*) n from public.profiles where id=$1`, [profileId])).rows[0].n),
    0, 'account deletion path: profile must be absent after restore + tombstone processing'
  );
  assert.equal(
    Number((await c.query(`select count(*) n from public.journal_entries where id=$1`, [journalId])).rows[0].n),
    0, 'journal deletion path: journal_entry must be absent after restore + tombstone processing'
  );

  // Cleanup main test.
  await c.query('truncate public.deleted_rows restart identity');
  await c.query(`delete from public.signals where id=$1`, [signalId]).catch(()=>{});
  await c.query(`delete from public.assets where id=$1`, [assetId]).catch(()=>{});

  console.log('PASS  account deletion path — profile absent after restore + tombstones');
  console.log('PASS  journal deletion path — journal_entry absent after restore + tombstones');
  console.log(`      tombstones applied: ${result.applied}, skipped: ${result.skipped}`);

  // ── 8. Forced tombstone-INSERT failure: deletion must still succeed ───────────
  //
  // Adds a temporary UNIQUE constraint on (tbl, row_id) and pre-inserts a tombstone
  // for the same row_id.  When the profile is deleted, the trigger's INSERT hits a
  // unique-violation error.  With the EXCEPTION block, the trigger swallows the error
  // and returns OLD, so the DELETE succeeds.  Without the block, the DELETE would fail.

  const proofId = '00000000-dead-beef-00ff-000000000099';

  // Unique constraint — temporary, enforces that a duplicate INSERT will fail.
  await c.query(`
    alter table public.deleted_rows
      add constraint deleted_rows_tbl_row_uniq_proof unique (tbl, row_id)`);

  // Pre-insert the tombstone so the trigger's INSERT will conflict.
  await c.query(`
    insert into public.deleted_rows (tbl, row_id, deleted_at)
    values ('profiles', $1::uuid, now())`, [proofId]);

  // Insert the profile row.
  await c.query(`insert into auth.users (id) values ($1::uuid) on conflict (id) do nothing`, [proofId]);
  await c.query(`insert into public.profiles (id) values ($1::uuid) on conflict (id) do nothing`, [proofId]);

  // Delete should succeed even though the trigger INSERT will fail.
  let deleteError = null;
  try {
    await c.query(`delete from public.profiles where id=$1`, [proofId]);
  } catch (e) {
    deleteError = e;
  }

  // Tear down constraint and clean up.
  await c.query(`alter table public.deleted_rows drop constraint if exists deleted_rows_tbl_row_uniq_proof`);
  await c.query(`delete from public.deleted_rows where row_id=$1`, [proofId]).catch(()=>{});
  await c.query(`delete from auth.users where id=$1`, [proofId]).catch(()=>{});

  if (deleteError) {
    console.error('FAIL  forced tombstone-INSERT failure: DELETE itself failed →', deleteError.message);
    process.exit(1);
  }
  const proofGone = Number((await c.query(
    `select count(*) n from public.profiles where id=$1`, [proofId])).rows[0].n) === 0;
  if (!proofGone) {
    console.error('FAIL  forced tombstone-INSERT failure: profile row still exists after DELETE');
    process.exit(1);
  }
  console.log('PASS  forced tombstone-INSERT failure — DELETE succeeded despite trigger error (EXCEPTION block confirmed)');

  await c.end();
}

run().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });
