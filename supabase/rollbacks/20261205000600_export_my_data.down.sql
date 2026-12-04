drop function if exists public.export_my_data();
delete from app_copy where key in ('export.row', 'export.failed');
