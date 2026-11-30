delete from ai_prompts where key = 'close_text' and version = 3;
update ai_prompts set is_active = true where key = 'close_text' and version = 2;
delete from supabase_migrations.schema_migrations where version = '20261128002600';
