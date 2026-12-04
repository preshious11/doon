drop view if exists live_record;
delete from vetting_settings where key = 'live_record_target';
delete from app_copy where key in ('stats.live.title', 'stats.live.line', 'stats.live.none', 'stats.live.note');
update app_copy set text = 'Signals total', version = version + 1, updated_at = now() where key = 'journal.totalR' and locale = 'en';
