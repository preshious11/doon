-- Rolls back 20261128002400_restore_removed_copy.sql: removes the 10 rows again and sets the watchlist title as 20261128002200 left it.
delete from app_copy where key in ('legal.modal.intro','legal.endMarker','legal.returning.title','legal.returning.intro','profile.name.line','setup.platforms.title','setup.platforms.line','setup.platforms.button','setup.watchlist.line','setup.watchlist.button');
update app_copy set text = 'Pick assets to follow' where key = 'setup.watchlist.title';
delete from supabase_migrations.schema_migrations where version = '20261128002400';
