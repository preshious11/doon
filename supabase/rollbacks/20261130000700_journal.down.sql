drop view journal_summary;
drop view journal_view;
drop table journal_entries;
delete from supabase_migrations.schema_migrations where version = '20261130000700';
