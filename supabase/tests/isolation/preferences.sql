-- Socket-only disposable replay with synthetic identities and mocked external services.
begin;
do $$ begin
 if inet_server_addr() is not null or current_setting('listen_addresses')<>'' or to_regclass('net.req_seq') is null then raise exception 'isolated replay required'; end if;
end $$;
insert into auth.users(id) values(md5('pref-a')::uuid),(md5('pref-b')::uuid);
select set_config('request.jwt.claim.sub',md5('pref-a')::uuid::text,true);
set local role authenticated;
do $$
declare r jsonb;
begin
 r:=account_preferences();
 assert r->'snapshot'->>'revision'='0';
 assert r->'snapshot'->'notifications'->>'alerts'='true';
 r:=account_preferences('{"markets":["crypto"],"notifications":{"news":true},"completeOnboarding":true}',0);
 assert r->>'status'='success';
 assert r->'snapshot'->>'onboardingDone'='true';
 assert r->'snapshot'->'notifications'->>'alerts'='true';
 assert account_preferences('{"markets":["forex"]}',0)->>'status'='conflict';
 assert account_preferences('{"platforms":["unknown-platform"]}',1)->>'status'='invalid';
 assert account_preferences(jsonb_build_object('platforms',jsonb_build_array((select slug from platforms limit 1),'unknown-platform')),1)->>'status'='invalid';
 assert account_preferences('{"notifications":{"news":"bad"}}',1)->>'status'='invalid';
 assert account_preferences('{"user_id":"someone-else"}',1)->>'status'='invalid';
 assert account_preferences('[]',1)->>'status'='invalid';
 assert account_preferences('null',1)->>'status'='invalid';
 assert account_preferences('{"markets":["crypto","unknown"]}',1)->>'status'='invalid';
 assert account_preferences()->'snapshot'->>'revision'='1';
 assert account_preferences('{"notifications":{"alerts":false}}',1)->>'status'='success';
 assert account_preferences('{"notifications":{"news":false}}',1)->>'status'='conflict';
 assert account_preferences()->'snapshot'->'notifications'->>'news'='true';
 assert not has_table_privilege(current_user,'user_markets','INSERT,UPDATE,DELETE');
 assert not has_column_privilege(current_user,'profiles','display_name','UPDATE');
 begin update profiles set experience_level='starting' where id=auth.uid(); assert false;
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub',md5('pref-b')::uuid::text,true);
do $$ begin
 assert account_preferences()->'snapshot'->>'revision'='0';
 assert account_preferences()->'snapshot'->'markets'='[]';
end $$;
reset role;
delete from notification_settings where user_id=md5('pref-b')::uuid;
set local role authenticated;
do $$ begin
 assert account_preferences()->'snapshot'->'notifications'->>'alerts'='true';
 assert account_preferences('{"notifications":{"news":true}}',0)->'snapshot'->'notifications'->>'alerts'='true';
end $$;
reset role;
create function public.fail_preference_fixture() returns trigger language plpgsql as $$ begin raise exception 'synthetic-secret'; end $$;
create trigger fail_preference_fixture before insert on user_markets for each row execute function fail_preference_fixture();
set local role authenticated;
do $$ begin
 assert account_preferences('{"displayName":"changed","markets":["crypto"],"completeOnboarding":true}',1)='{"status":"failed"}';
 assert account_preferences()->'snapshot'->>'revision'='1';
 assert account_preferences()->'snapshot'->>'displayName'='';
 assert account_preferences()->'snapshot'->>'onboardingDone'='false';
end $$;
reset role;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{}',true);
set local role authenticated;
do $$ begin assert account_preferences()='{"status":"unauthorized"}'; end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.account_preferences(); assert false;
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role service_role;
do $$ begin
 assert not has_function_privilege(current_user,'account_preferences(jsonb,bigint)','EXECUTE');
 assert not has_table_privilege(current_user,'notification_settings','UPDATE');
end $$;
rollback;
