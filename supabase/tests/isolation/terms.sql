-- Disposable socket-only PostgreSQL; all identities and external responses are synthetic.
begin;
do $$ begin assert inet_server_addr() is null and current_setting('listen_addresses')='' and to_regclass('net.req_seq') is not null; end $$;
insert into auth.users(id) values(md5('terms-a')::uuid),(md5('terms-b')::uuid),(md5('terms-delete')::uuid);
insert into signals(id,asset_id,direction,timeframe,entry_price,stop_loss,tp1,status,is_sample,published_at)
 select md5('terms-signal')::uuid,id,'buy','1h',100,90,120,'cancelled',true,now() from assets limit 1;
select set_config('request.jwt.claim.sub',md5('terms-a')::uuid::text,true);
set local role authenticated;
do $$ declare t text; n int; begin
 assert not public.terms_eligible(); assert public.terms_status()->>'status'='required';
 assert not exists (select from public.market_data_state()), 'unaccepted callers cannot read market observations';
 foreach t in array array['latest_prices','signals','signal_events','news_articles','news_article_assets','market_alerts','lessons','signal_marks','rule_lessons','market_context','journal_entries',
 'signal_stats','results_scope','results_equity_curve','results_summary','signal_history','journal_view','journal_summary','rule_lessons_current','results_strict','live_record'] loop
   execute format('select count(*) from public.%I',t) into n; assert n=0,t||' exposed rows';
 end loop;
 begin perform public.quiet_market_summary(); assert false; exception when raise_exception then assert sqlerrm='terms_required'; end;
 begin insert into journal_entries(signal_id) values(md5('terms-signal')::uuid); assert false; exception when insufficient_privilege then null; end;
 assert not has_function_privilege(current_user,'public.terms_eligible_for(uuid)','execute');
 assert not has_function_privilege(current_user,'public.activate_terms(text,jsonb)','execute');
 begin update profiles set terms_version='forged',terms_accepted_at='1999-01-01' where id=auth.uid(); assert false; exception when insufficient_privilege then null; end;
 begin perform public.accept_terms('forged'); assert false; exception when raise_exception then assert sqlerrm='these terms are out of date; reload and try again'; end;
 -- Recovery and preferences remain available; completion is never an authorization signal.
 begin update profiles set onboarding_step=4 where id=auth.uid(); assert false; exception when insufficient_privilege then null; end;
 assert public.account_preferences('{"completeOnboarding":true,"markets":["crypto"],"notifications":{"alerts":false}}',0)->>'status'='success';
 assert exists(select from profiles where id=auth.uid() and onboarding_step=4 and onboarding_completed_at is not null);
 assert exists(select from user_markets where user_id=auth.uid() and asset_class='crypto');
 assert exists(select from notification_settings where user_id=auth.uid() and not market_alerts);
 assert public.export_my_data()->'profile'->>'terms_version' is null;
 assert not public.terms_eligible();
 perform public.accept_terms((select value from app_flags where key='terms_version'));
 assert public.terms_eligible();
 assert public.terms_status()->>'status'='accepted';
 assert exists (select from public.market_data_state()), 'accepted callers can read market status';
 assert exists(select from signals where id=md5('terms-signal')::uuid);
 insert into journal_entries(signal_id,note) values(md5('terms-signal')::uuid,'synthetic own note');
 update journal_entries set note='updated' where signal_id=md5('terms-signal')::uuid;
 assert (select note from journal_entries)='updated';
 perform public.quiet_market_summary();
 foreach t in array array['signal_stats','results_scope','results_equity_curve','results_summary','signal_history','journal_view','journal_summary','rule_lessons_current','results_strict','live_record'] loop
   execute format('select count(*) from public.%I',t) into n;
 end loop;
end $$;
reset role;
do $$ begin
 assert (select terms_version is null from profiles where id=md5('terms-b')::uuid);
 assert (select terms_accepted_at>now()-interval '1 minute' from profiles where id=md5('terms-a')::uuid);
 -- Cannot activate missing/incomplete documents, mutate a published document or erase configuration.
 begin update app_flags set value='missing' where key='terms_version'; assert false; exception when raise_exception then assert sqlerrm='terms_documents_required'; end;
 begin perform activate_terms('invalid','[{"kind":"terms","title":"x","updated_label":"x","sections":[]}]'); assert false;
 exception when raise_exception then assert sqlerrm='invalid_legal_documents'; end;
 begin update legal_documents set title='changed'; assert false; exception when raise_exception then assert sqlerrm='legal_documents_are_immutable'; end;
 begin delete from app_flags where key='terms_version'; assert false; exception when raise_exception then assert sqlerrm='terms_configuration_required'; end;
 perform activate_terms('terms-test-v2',(select jsonb_agg(jsonb_build_object('kind',kind,'title',title,'updated_label',updated_label,'sections',sections))
   from current_legal()));
 assert (select terms_version='2026-11-24' from profiles where id=md5('terms-a')::uuid);
end $$;
set local role authenticated;
do $$ declare n int; begin
 assert not terms_eligible(); assert terms_status()->>'version'='terms-test-v2';
 update journal_entries set note='forbidden'; get diagnostics n=row_count; assert n=0;
 delete from journal_entries; get diagnostics n=row_count; assert n=0;
 begin insert into journal_entries(signal_id) values(md5('terms-signal')::uuid); assert false; exception when insufficient_privilege then null; end;
 begin perform accept_terms('2026-11-24'); assert false; exception when raise_exception then assert sqlerrm='these terms are out of date; reload and try again'; end;
 perform accept_terms('terms-test-v2');
 delete from journal_entries; get diagnostics n=row_count; assert n=1;
end $$;
reset role;
-- Signup records only a current valid version with the server's timestamp, never a forged timestamp.
insert into auth.users(id,raw_user_meta_data) values(md5('terms-signup')::uuid,'{"terms_version":"terms-test-v2","terms_accepted_at":"1999-01-01"}');
do $$ begin assert (select terms_accepted_at>now()-interval '1 minute' from profiles where id=md5('terms-signup')::uuid); end $$;
select set_config('request.jwt.claim.sub',md5('terms-b')::uuid::text,true);
set local role authenticated;
do $$ begin assert not terms_eligible(); assert (export_my_data()->'profile'->>'id')=auth.uid()::text; end $$;
reset role;
select set_config('request.jwt.claim.sub',md5('terms-delete')::uuid::text,true);
set local role authenticated;
select delete_my_account();
reset role;
do $$ begin assert not exists(select from auth.users where id=md5('terms-delete')::uuid); end $$;
-- Simulate pre-existing missing configuration, without weakening the production trigger.
alter table public.app_flags disable trigger terms_activation_check;
delete from app_flags where key='terms_version';
alter table public.app_flags enable trigger terms_activation_check;
set local role authenticated;
do $$ begin assert terms_status()='{"status":"unavailable"}'; assert not terms_eligible(); end $$;
reset role;
select set_config('request.jwt.claim.sub','',true); select set_config('request.jwt.claims','{}',true);
set local role anon;
do $$ begin
 perform current_legal();
 begin perform accept_terms('x'); assert false; exception when insufficient_privilege then null; end;
 begin perform terms_status(); assert false; exception when insufficient_privilege then null; end;
 begin perform * from signals; assert false; exception when insufficient_privilege then null; end;
end $$;
reset role;
-- Safe grants and paths; no new user-supplied identity RPC.
do $$ declare p record; t text; begin
 assert exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='app_flags');
 foreach t in array array['latest_prices','signals','signal_events','news_articles','news_article_assets','market_alerts','lessons','signal_marks','rule_lessons','market_context','journal_entries'] loop
   assert exists(select from pg_policies where schemaname='public' and tablename=t and policyname='terms_required' and permissive='RESTRICTIVE');
   if t<>'journal_entries' then assert not has_table_privilege('authenticated','public.'||t,'INSERT,UPDATE,DELETE'); end if;
 end loop;
 for p in select proname,proconfig from pg_proc where pronamespace='public'::regnamespace and proname in
 ('terms_eligible','terms_status','terms_eligible_for','accept_terms','current_legal','handle_new_user','activate_terms','quiet_market_summary') loop
   assert 'search_path=pg_catalog, public, pg_temp'=any(p.proconfig),p.proname||' unsafe path';
 end loop;
end $$;
rollback;
-- PostgREST read-only requests can use the predicate; stale-snapshot transactions cannot.
begin read only;
set local role anon;
do $$ begin assert (select count(*) from public.current_legal())=2; end $$;
rollback;
begin isolation level repeatable read;
set local role authenticated;
do $$ begin
 begin perform public.terms_eligible(); assert false;
 exception when raise_exception then assert sqlerrm='terms_read_committed_required'; end;
end $$;
rollback;
