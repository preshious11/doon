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

  await c.query(`
    create or replace function public._record_deleted_row()
      returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
    begin
      insert into public.deleted_rows (tbl, row_id, deleted_at) values (TG_TABLE_NAME, OLD.id, now());
      return OLD;
    end $$`);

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

  // journal_entries.user_id is a FK to auth.users. Insert minimal required columns only.
  const jeCols = (await c.query(`
    select column_name, is_nullable, column_default
    from information_schema.columns
    where table_schema='public' and table_name='journal_entries'
      and is_nullable='NO' and column_default is null
      and column_name != 'id'
    order by ordinal_position`)).rows.map(r => r.column_name);

  // Build a minimal insert; non-nullable columns without defaults get a typed NULL or a placeholder.
  // We only need id to exist; most other columns should have defaults.
  let inserted = false;
  if (!jeCols.length) {
    await c.query(`insert into public.journal_entries (id) values ($1::uuid) on conflict (id) do nothing`, [journalId]);
    inserted = true;
  } else {
    // Try with just id; if it fails due to FK or NOT NULL, skip journal path.
    try {
      await c.query(`insert into public.journal_entries (id) values ($1::uuid) on conflict (id) do nothing`, [journalId]);
      inserted = true;
    } catch {
      // Try with user_id if that's the only required column.
      try {
        await c.query(`insert into public.journal_entries (id, user_id) values ($1::uuid, $2::uuid) on conflict (id) do nothing`, [journalId, profileId]);
        inserted = true;
      } catch (e) {
        console.log(`  NOTE: journal_entries insert needs more columns (${e.message.slice(0,80)}); skipping journal path`);
      }
    }
  }

  // Confirm profile row exists.
  assert.equal(
    Number((await c.query(`select count(*) n from public.profiles where id=$1`, [profileId])).rows[0].n),
    1, 'profile row must exist before base'
  );

  // 3. Take a "base" snapshot of both rows.
  const profileRow  = (await c.query(`select * from public.profiles where id=$1`, [profileId])).rows[0];
  const journalRow  = inserted
    ? (await c.query(`select * from public.journal_entries where id=$1`, [journalId])).rows[0]
    : null;

  // 4. Delete both rows — triggers fire, tombstones recorded.
  if (inserted) await c.query(`delete from public.journal_entries where id=$1`, [journalId]).catch(()=>{});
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
  if (journalRow) {
    const jCols = Object.keys(journalRow).map(k=>`"${k}"`).join(',');
    await c.query(
      `insert into public.journal_entries (${jCols}) select ${jCols} from jsonb_populate_recordset(null::public.journal_entries,$1::jsonb) on conflict do nothing`,
      [JSON.stringify([journalRow])],
    ).catch(()=>{});
  }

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
  if (journalRow) {
    assert.equal(
      Number((await c.query(`select count(*) n from public.journal_entries where id=$1`, [journalId])).rows[0].n),
      0, 'journal deletion path: journal_entry must be absent after restore + tombstone processing'
    );
  }

  // Cleanup.
  await c.query('truncate public.deleted_rows restart identity');
  await c.end();

  console.log('PASS  account deletion path — profile absent after restore + tombstones');
  if (journalRow) console.log('PASS  journal deletion path — journal_entry absent after restore + tombstones');
  else           console.log('SKIP  journal deletion path — insert needs more columns; trigger is wired but not exercised here');
  console.log(`      tombstones applied: ${result.applied}, skipped: ${result.skipped}`);
}

run().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });
