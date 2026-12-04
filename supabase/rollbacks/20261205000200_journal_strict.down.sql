-- Views cannot drop columns with create or replace; drop and recreate as before this migration (see 20261130000700_journal.sql).
drop view if exists journal_summary; drop view if exists journal_view;
-- then re-run the two create view statements from supabase/migrations/20261130000700_journal.sql and the grants.
delete from app_copy where key = 'journal.finalExit';
