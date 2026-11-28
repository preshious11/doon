-- 1. Backend switches the app reads. A switch can be flipped here without shipping a new build.
create table app_flags (
  key text primary key,
  value text not null,
  description text not null default '',
  updated_at timestamptz not null default now()
);
alter table app_flags enable row level security;
create policy app_flags_read on app_flags for select to authenticated using (true);
revoke all on app_flags from anon, authenticated;
grant select on app_flags to authenticated;

insert into app_flags (key, value, description) values
  ('publisher_images_enabled', 'true', 'Show publisher images on news cards and lesson covers. Set to false to hide them everywhere.');

-- 2. News summaries keep up to 600 characters (they were cut at 200), so a card can end on a sentence near 500.
do $$
declare def text;
begin
  select pg_get_functiondef('public.process_feed_response(uuid, integer, text, jsonb)'::regprocedure) into def;
  if def like '%length(summary) > 200%' then
    def := replace(def, 'length(summary) > 200', 'length(summary) > 600');
    def := replace(def, 'left(summary, 197)', 'left(summary, 597)');
    execute def;
  end if;
end $$;
