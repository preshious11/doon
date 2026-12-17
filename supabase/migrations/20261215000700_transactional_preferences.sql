-- Coordinate this migration with the application release. Legacy direct writes fail closed.
alter table public.profiles add column preference_revision bigint not null default 0 check (preference_revision >= 0);
revoke insert, update, delete, truncate on public.user_markets, public.user_platforms,
 public.watchlist_items, public.notification_settings from public, anon, authenticated, service_role;
revoke insert, update, delete, truncate on public.profiles from public, anon, authenticated, service_role;
revoke update (experience_level,onboarding_step,onboarding_completed_at,updated_at,display_name)
 on public.profiles from authenticated;

create function public.account_preferences(p_patch jsonb default null, p_expected bigint default null)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
declare
 uid uuid:=auth.uid();
 rev bigint;
 result text:='success';
 key text;
 items jsonb;
 snapshot jsonb;
begin
 if uid is null then return jsonb_build_object('status','unauthorized'); end if;
 select preference_revision into rev from public.profiles where id=uid for update;
 if not found then return jsonb_build_object('status','unavailable'); end if;
 if p_patch is not null then
   if jsonb_typeof(p_patch)<>'object' or p_expected is null or p_expected<0 then
     return jsonb_build_object('status','invalid');
   end if;
   if exists(select from jsonb_object_keys(p_patch) k where k not in
       ('displayName','experience','markets','platforms','watchlist','notifications','completeOnboarding')) then
     return jsonb_build_object('status','invalid');
   end if;
   if p_patch ? 'displayName' and (jsonb_typeof(p_patch->'displayName')<>'string' or char_length(p_patch->>'displayName')>50) then
     return jsonb_build_object('status','invalid');
   end if;
   if p_patch ? 'experience' and (jsonb_typeof(p_patch->'experience')<>'string' or not exists(
     select from public.experience_levels where id=p_patch->>'experience')) then
     return jsonb_build_object('status','invalid');
   end if;
   foreach key in array array['markets','platforms','watchlist'] loop
     if p_patch ? key then
       items:=p_patch->key;
       if jsonb_typeof(items)<>'array' then return jsonb_build_object('status','invalid'); end if;
       if jsonb_array_length(items)>1000 or exists(select from jsonb_array_elements(items) v where jsonb_typeof(v)<>'string')
         or (select count(*)<>count(distinct value) from jsonb_array_elements_text(items)) then
         return jsonb_build_object('status','invalid');
       end if;
       if key='markets' and exists(select from jsonb_array_elements_text(items) v where v not in ('forex','crypto','stock','index','commodity')) then
         return jsonb_build_object('status','invalid');
       elsif key='platforms' and exists(select from jsonb_array_elements_text(items) v where not exists(select from public.platforms p where p.slug=v)) then
         return jsonb_build_object('status','invalid');
       elsif key='watchlist' and exists(select from jsonb_array_elements_text(items) v where not exists(select from public.assets a where a.symbol=v)) then
         return jsonb_build_object('status','invalid');
       end if;
     end if;
   end loop;
   if p_patch ? 'notifications' then
     if jsonb_typeof(p_patch->'notifications')<>'object' then return jsonb_build_object('status','invalid'); end if;
     if exists(select from jsonb_each(p_patch->'notifications') e where e.key not in ('signals','updates','alerts','news') or jsonb_typeof(value)<>'boolean') then
       return jsonb_build_object('status','invalid');
     end if;
   end if;
   if p_patch ? 'completeOnboarding' and p_patch->'completeOnboarding'<>'true'::jsonb then return jsonb_build_object('status','invalid'); end if;
   if rev<>p_expected then result:='conflict';
   else
     -- The exception block rolls back every write, including the revision, before returning a safe error.
     begin
       update public.profiles set
         display_name=case when p_patch ? 'displayName' then nullif(p_patch->>'displayName','') else display_name end,
         experience_level=case when p_patch ? 'experience' then p_patch->>'experience' else experience_level end,
         onboarding_completed_at=case when p_patch ? 'completeOnboarding' then coalesce(onboarding_completed_at,clock_timestamp()) else onboarding_completed_at end,
         onboarding_step=case when p_patch ? 'completeOnboarding' then 4 else onboarding_step end
       where id=uid;
       if p_patch ? 'markets' then
         delete from public.user_markets where user_id=uid;
         insert into public.user_markets(user_id,asset_class,position)
           select uid,v::public.asset_class,(ord-1)::smallint from jsonb_array_elements_text(p_patch->'markets') with ordinality x(v,ord);
       end if;
       if p_patch ? 'platforms' then
         delete from public.user_platforms where user_id=uid;
         insert into public.user_platforms(user_id,platform_id)
           select uid,p.id from public.platforms p join jsonb_array_elements_text(p_patch->'platforms') v on p.slug=v;
       end if;
       if p_patch ? 'watchlist' then
         delete from public.watchlist_items where user_id=uid;
         insert into public.watchlist_items(user_id,asset_id,created_at)
           select uid,a.id,clock_timestamp()+ord*interval '1 microsecond'
           from jsonb_array_elements_text(p_patch->'watchlist') with ordinality x(v,ord) join public.assets a on a.symbol=v;
       end if;
       if p_patch ? 'notifications' then
         insert into public.notification_settings(user_id) values(uid) on conflict do nothing;
         update public.notification_settings set
           new_signals=coalesce((p_patch->'notifications'->>'signals')::boolean,new_signals),
           signal_updates=coalesce((p_patch->'notifications'->>'updates')::boolean,signal_updates),
           market_alerts=coalesce((p_patch->'notifications'->>'alerts')::boolean,market_alerts),
           news=coalesce((p_patch->'notifications'->>'news')::boolean,news)
         where user_id=uid;
       end if;
       update public.profiles set preference_revision=preference_revision+1 where id=uid returning preference_revision into rev;
     exception when others then return jsonb_build_object('status','failed'); end;
   end if;
 end if;
 select jsonb_build_object(
   'revision',rev,'displayName',coalesce(p.display_name,''),'experience',p.experience_level,
   'onboardingDone',p.onboarding_completed_at is not null,
   'markets',coalesce((select jsonb_agg(asset_class order by position,created_at) from public.user_markets where user_id=uid),'[]'),
   'platforms',coalesce((select jsonb_agg(pl.slug order by pl.slug) from public.user_platforms up join public.platforms pl on pl.id=up.platform_id where up.user_id=uid),'[]'),
   'watchlist',coalesce((select jsonb_agg(a.symbol order by w.created_at,a.symbol) from public.watchlist_items w join public.assets a on a.id=w.asset_id where w.user_id=uid),'[]'),
   'notifications',jsonb_build_object('signals',coalesce(n.new_signals,true),'updates',coalesce(n.signal_updates,true),
     'alerts',coalesce(n.market_alerts,true),'news',coalesce(n.news,false))
 ) into snapshot from public.profiles p left join public.notification_settings n on n.user_id=p.id where p.id=uid;
 return jsonb_build_object('status',result,'snapshot',snapshot);
end $$;
revoke all on function public.account_preferences(jsonb,bigint) from public,anon,service_role;
grant execute on function public.account_preferences(jsonb,bigint) to authenticated;
