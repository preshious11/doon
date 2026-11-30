update data_sources set credit = 'Bitcoin sentiment: Source: Alternative.me' where id = 'alternative-me';
delete from app_copy where locale = 'en' and key in ('quiet.assets', 'quiet.assets.one', 'quiet.frames', 'quiet.frames.one');
update app_copy set text = 'In the last 24 hours we checked {assets} assets on {timeframes} timeframes.' where locale = 'en' and key = 'quiet.checked';
delete from supabase_migrations.schema_migrations where version = '20261130001300';
