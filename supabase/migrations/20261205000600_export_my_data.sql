-- Release pass: the signed-in person can download their own data (privacy: access to personal data).
create or replace function public.export_my_data()
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare uid uuid := auth.uid(); out jsonb;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  select jsonb_build_object(
    'exported_at', now(),
    'account', (select jsonb_build_object('email', u.email, 'created_at', u.created_at) from auth.users u where u.id = uid),
    'profile', (select to_jsonb(p) from profiles p where p.id = uid),
    'markets', coalesce((select jsonb_agg(to_jsonb(m)) from user_markets m where m.user_id = uid), '[]'),
    'platforms', coalesce((select jsonb_agg(to_jsonb(m)) from user_platforms m where m.user_id = uid), '[]'),
    'watchlist', coalesce((select jsonb_agg(to_jsonb(m)) from watchlist_items m where m.user_id = uid), '[]'),
    'notification_settings', coalesce((select jsonb_agg(to_jsonb(m)) from notification_settings m where m.user_id = uid), '[]'),
    'journal', coalesce((select jsonb_agg(to_jsonb(m)) from journal_entries m where m.user_id = uid), '[]'),
    'notifications', coalesce((select jsonb_agg(jsonb_build_object('kind', m.kind, 'title', m.title, 'body', m.body, 'sent_at', m.sent_at)) from notification_log m where m.user_id = uid), '[]')
  ) into out;
  return out;
end $function$;
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

insert into app_copy (key, locale, text, version, max_len) values
 ('export.row', 'en', 'Download my data', 1, 30),
 ('export.failed', 'en', 'Could not prepare your data. Try again in a moment.', 1, 100)
on conflict (key, locale) do nothing;
