-- Run on both main+DOON-108 and main+DOON-107+DOON-108 disposable schemas.
begin;
do $$ begin assert inet_server_addr() is null and current_setting('listen_addresses')=''; end $$;
insert into auth.users(id) values(md5('preference-recovery')::uuid);
select set_config('request.jwt.claim.sub',md5('preference-recovery')::uuid::text,true);
set local role authenticated;
do $$ declare r jsonb; begin
 assert not terms_eligible();
 if to_regprocedure('public.account_preferences(jsonb,bigint)') is not null then
   execute 'select public.account_preferences($1,$2)' into r using
     '{"notifications":{"signals":false,"updates":false,"alerts":false,"news":false},"completeOnboarding":true}'::jsonb,0::bigint;
   assert r->>'status'='success' and r->'snapshot'->>'revision'='1';
   assert r->'snapshot'->'notifications'->>'alerts'='false';
   execute 'select public.account_preferences($1,$2)' into r using '{"notifications":{"news":true}}'::jsonb,0::bigint;
   assert r->>'status'='conflict';
   begin update profiles set onboarding_step=4 where id=auth.uid(); assert false; exception when insufficient_privilege then null; end;
 else
   update notification_settings set new_signals=false,signal_updates=false,market_alerts=false,news=false where user_id=auth.uid();
   update profiles set onboarding_completed_at=now(),onboarding_step=4 where id=auth.uid();
 end if;
 assert (select not new_signals and not signal_updates and not market_alerts and not news from notification_settings where user_id=auth.uid());
 assert not terms_eligible(), 'onboarding is not consent';
 perform accept_terms((select value from app_flags where key='terms_version'));
 assert terms_eligible();
end $$;
rollback;
