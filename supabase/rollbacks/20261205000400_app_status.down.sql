drop function if exists app_status();
delete from app_flags where key in ('maintenance_mode', 'min_app_version');
delete from app_copy where key in ('maintenance.title', 'maintenance.body', 'update.title', 'update.body', 'update.action');
