revoke execute on function results_metrics(jsonb) from authenticated;
delete from supabase_migrations.schema_migrations where version = '20261130000300';
