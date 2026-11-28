-- Rolls back 20261128002100_setup_copy.sql: the earlier wording comes back and the new setup keys are removed.
update app_copy set text = 'Your account is ready.' where key = 'verified.subtitle';
update app_copy set text = 'Continue' where key = 'verified.button';
delete from app_copy where key like 'setup.markets.%' or key like 'setup.experience.%' or key like 'setup.platforms.%' or key in ('setup.watchlist.line', 'setup.watchlist.button', 'legal.close');
update app_copy set text = 'Pick assets to follow' where key = 'setup.watchlist.title';
delete from supabase_migrations.schema_migrations where version = '20261128002100';
