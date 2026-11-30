drop view results_summary;
drop view results_equity_curve;
drop view results_scope;
drop function results_metrics(jsonb);
delete from supabase_migrations.schema_migrations where version = '20261130000200';
