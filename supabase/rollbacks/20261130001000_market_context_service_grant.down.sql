revoke select, insert, update on market_context from service_role;
delete from supabase_migrations.schema_migrations where version = '20261130001000';
