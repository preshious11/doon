-- Undo 20261128002300: go back to rule notes version 1, signal_text version 2 and close_text version 1.
delete from rule_explainers where rule in ('ema_cross', 'breakout') and version = 2;
update rule_explainers set is_active = true where rule in ('ema_cross', 'breakout') and version = 1;
delete from ai_prompts where key = 'signal_text' and version = 3;
update ai_prompts set is_active = true where key = 'signal_text' and version = 2;
delete from ai_prompts where key = 'close_text' and version = 2;
update ai_prompts set is_active = true where key = 'close_text' and version = 1;
delete from supabase_migrations.schema_migrations where version = '20261128002300';
