-- Tombstone table: records every deleted row so incremental backups can replicate
-- deletions. Without this, restoring from base + incrementals would leave deleted
-- rows in the restored DB (the base captured them; the incremental has no delete op).
--
-- Covered paths:
--   • Account deletion: DELETE on profiles (triggered when auth.users cascade fires)
--   • Journal deletion: DELETE on journal_entries (user-initiated)
--
-- Backup inclusion: deleted_rows is a plain table; backup.js exports it as part of
-- every base and incremental. restore-check.js reads it after applying all backups
-- and deletes the matching rows from their source tables.

CREATE TABLE IF NOT EXISTS public.deleted_rows (
  id         bigserial   PRIMARY KEY,
  tbl        text        NOT NULL,
  row_id     uuid        NOT NULL,
  deleted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS deleted_rows_tbl_deleted_at
  ON public.deleted_rows (tbl, deleted_at DESC);

-- ── Trigger function ──────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public._record_deleted_row()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.deleted_rows (tbl, row_id, deleted_at)
  VALUES (TG_TABLE_NAME, OLD.id, now());
  RETURN OLD;
EXCEPTION
  WHEN OTHERS THEN
    -- Tombstone is best-effort: a failure must never block the deletion.
    RETURN OLD;
END $$;

-- ── Triggers ─────────────────────────────────────────────────────────────────

DROP TRIGGER IF EXISTS trg_tombstone_profiles ON public.profiles;
CREATE TRIGGER trg_tombstone_profiles
  BEFORE DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public._record_deleted_row();

DROP TRIGGER IF EXISTS trg_tombstone_journal_entries ON public.journal_entries;
CREATE TRIGGER trg_tombstone_journal_entries
  BEFORE DELETE ON public.journal_entries
  FOR EACH ROW EXECUTE FUNCTION public._record_deleted_row();

-- ── Permissions ───────────────────────────────────────────────────────────────

ALTER TABLE public.deleted_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.deleted_rows FROM public, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.deleted_rows TO postgres;
REVOKE ALL ON FUNCTION public._record_deleted_row() FROM public, anon, authenticated;
