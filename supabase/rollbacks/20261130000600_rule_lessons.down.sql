drop view rule_lessons_current;
drop table rule_lessons;
delete from supabase_migrations.schema_migrations where version = '20261130000600';
