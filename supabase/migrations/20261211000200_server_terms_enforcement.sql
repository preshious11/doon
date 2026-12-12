-- DOON-108. Apply transactionally; current documents are immutable and activation is serialized.
-- Lock order: push send gate (when applicable), terms gate, then account/delivery rows.
create function public.lock_terms_shared() returns void language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$ begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'terms_read_committed_required'; end if;
 perform pg_advisory_xact_lock_shared(108,1);
end $$;
revoke all on function public.lock_terms_shared() from public,anon,authenticated,service_role;

create function public.valid_terms_version(v text) returns boolean language sql stable security definer
set search_path=pg_catalog,public,pg_temp as $$
 select coalesce(v<>'' and v=btrim(v) and length(v)<=64 and
   (select count(*)=2 from public.legal_documents d where d.version=v and d.kind in ('terms','privacy')
     and btrim(d.title)<>'' and btrim(d.updated_label)<>'' and jsonb_typeof(d.sections)='array'
     and d.sections<>'[]'::jsonb
     and not exists(select from jsonb_array_elements(case when jsonb_typeof(d.sections)='array' then d.sections else '[]'::jsonb end) s
       where jsonb_typeof(s)<>'object' or jsonb_typeof(s->'heading') is distinct from 'string'
       or jsonb_typeof(s->'body') is distinct from 'string' or btrim(s->>'heading')='' or btrim(s->>'body')='')),false)
$$;
revoke all on function public.valid_terms_version(text) from public,anon,authenticated,service_role;

-- Internal recipient lookup is deliberately not exposed through PostgREST.
create function public.terms_eligible_for(u uuid) returns boolean language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
declare v text;
begin
 perform public.lock_terms_shared();
 select value into v from public.app_flags where key='terms_version';
 return u is not null and public.valid_terms_version(v) and exists(select from public.profiles p
   where p.id=u and p.terms_version=v and p.terms_accepted_at is not null and p.terms_accepted_at<=clock_timestamp());
end $$;
revoke all on function public.terms_eligible_for(uuid) from public,anon,authenticated,service_role;
create function public.terms_eligible() returns boolean language sql volatile security definer
set search_path=pg_catalog,public,pg_temp as $$ select public.terms_eligible_for(auth.uid()) $$;
revoke all on function public.terms_eligible() from public,anon,service_role;
grant execute on function public.terms_eligible() to authenticated;

create function public.terms_status() returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
declare v text;
begin
 if auth.uid() is null then return jsonb_build_object('status','unavailable'); end if;
 perform public.lock_terms_shared();
 select value into v from public.app_flags where key='terms_version';
 if not public.valid_terms_version(v) then return jsonb_build_object('status','unavailable'); end if;
 return jsonb_build_object('status',case when public.terms_eligible() then 'accepted' else 'required' end,'version',v);
end $$;
revoke all on function public.terms_status() from public,anon,service_role;
grant execute on function public.terms_status() to authenticated;

-- Statement-level locking is before any flag/document row lock, including direct administrator SQL.
create function public.lock_terms_activation() returns trigger language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$ begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'terms_read_committed_required'; end if;
 perform pg_advisory_xact_lock(108,1); return null;
end $$;
create function public.check_terms_activation() returns trigger language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$ begin
 if tg_op='DELETE' then
   if old.key='terms_version' then raise exception 'terms_configuration_required'; end if;
   return old;
 end if;
 if tg_op='UPDATE' and old.key='terms_version' and new.key<>'terms_version' then raise exception 'terms_configuration_required'; end if;
 if new.key='terms_version' and not public.valid_terms_version(new.value) then raise exception 'terms_documents_required'; end if;
 return new;
end $$;
create function public.immutable_legal_document() returns trigger language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$ begin raise exception 'legal_documents_are_immutable'; end $$;
revoke all on function public.lock_terms_activation(),public.check_terms_activation(),public.immutable_legal_document() from public,anon,authenticated,service_role;
create trigger terms_activation_lock before insert or update or delete or truncate on public.app_flags
 for each statement execute function public.lock_terms_activation();
create trigger terms_activation_check before insert or update or delete on public.app_flags
 for each row execute function public.check_terms_activation();
create trigger legal_publication_lock before insert or update or delete or truncate on public.legal_documents
 for each statement execute function public.lock_terms_activation();
create trigger legal_immutable before update or delete or truncate on public.legal_documents
 for each statement execute function public.immutable_legal_document();
create trigger terms_no_truncate before truncate on public.app_flags
 for each statement execute function public.immutable_legal_document();

-- Owner-only publishing RPC; both documents and the version pointer commit together.
create function public.activate_terms(p_version text,p_documents jsonb) returns void language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
begin
 perform pg_advisory_xact_lock(108,1);
 if p_version is null or btrim(p_version)='' or p_version<>btrim(p_version) or length(p_version)>64
   or jsonb_typeof(p_documents) is distinct from 'array' then raise exception 'invalid_legal_documents'; end if;
 if jsonb_array_length(p_documents)<>2 then raise exception 'invalid_legal_documents'; end if;
 if exists(select from jsonb_array_elements(p_documents) d where jsonb_typeof(d)<>'object') then raise exception 'invalid_legal_documents'; end if;
 if exists(select from jsonb_array_elements(p_documents) d where jsonb_typeof(d->'kind') is distinct from 'string'
   or jsonb_typeof(d->'title') is distinct from 'string' or jsonb_typeof(d->'updated_label') is distinct from 'string')
   then raise exception 'invalid_legal_documents'; end if;
 if exists(select from jsonb_array_elements(p_documents) d where
   exists(select from jsonb_object_keys(d) k where k not in ('kind','title','updated_label','sections')))
   then raise exception 'invalid_legal_documents'; end if;
 begin
   insert into public.legal_documents(kind,version,title,updated_label,sections)
     select d->>'kind',p_version,d->>'title',d->>'updated_label',d->'sections' from jsonb_array_elements(p_documents) d;
   if not public.valid_terms_version(p_version) then raise exception 'invalid_legal_documents'; end if;
   insert into public.app_flags(key,value) values('terms_version',p_version)
     on conflict(key) do update set value=excluded.value;
 exception when others then raise exception 'invalid_legal_documents'; end;
end $$;
revoke all on function public.activate_terms(text,jsonb) from public,anon,authenticated,service_role;

create or replace function public.accept_terms(p_version text) returns void language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
declare v text;
begin
 if auth.uid() is null then raise exception 'sign in first'; end if;
 perform public.lock_terms_shared();
 select value into v from public.app_flags where key='terms_version';
 if not public.valid_terms_version(v) or p_version is distinct from v then
   raise exception 'these terms are out of date; reload and try again'; end if;
 update public.profiles set terms_accepted_at=case when terms_version=p_version then coalesce(terms_accepted_at,clock_timestamp()) else clock_timestamp() end,
   terms_version=p_version where id=auth.uid();
 if not found then raise exception 'account_unavailable'; end if;
end $$;
revoke all on function public.accept_terms(text) from public,anon,service_role;
grant execute on function public.accept_terms(text) to authenticated;

create or replace function public.handle_new_user() returns trigger language plpgsql security definer
set search_path=pg_catalog,public,pg_temp as $$
declare accepted text:=new.raw_user_meta_data->>'terms_version'; v text;
begin
 perform public.lock_terms_shared();
 select value into v from public.app_flags where key='terms_version';
 if accepted=v and public.valid_terms_version(v) then
   insert into public.profiles(id,terms_version,terms_accepted_at) values(new.id,v,clock_timestamp());
 else insert into public.profiles(id) values(new.id); end if;
 insert into public.notification_settings(user_id) values(new.id);
 return new;
end $$;
revoke all on function public.handle_new_user() from public,anon,authenticated,service_role;
create or replace function public.current_legal() returns table(kind text,version text,title text,updated_label text,sections jsonb)
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare v text;
begin
 perform public.lock_terms_shared();
 select value into v from public.app_flags where key='terms_version';
 if public.valid_terms_version(v) then return query select d.kind,d.version,d.title,d.updated_label,d.sections
   from public.legal_documents d where d.version=v order by d.kind desc; end if;
end $$;
revoke all on function public.current_legal() from public,service_role;
grant execute on function public.current_legal() to anon,authenticated;

-- Identity/ownership policies remain in place. These policies AND with every permissive policy.
do $$ declare t text; begin
 foreach t in array array['latest_prices','signals','signal_events','news_articles','news_article_assets',
   'market_alerts','lessons','signal_marks','rule_lessons','market_context','journal_entries'] loop
   execute format('create policy terms_required on public.%I as restrictive for all to authenticated using ((select public.terms_eligible())) with check ((select public.terms_eligible()))',t);
 end loop;
end $$;

-- Explicit outer guards also suppress aggregate empty rows. Most views can use caller privileges.
-- results_strict/live_record and signal_history retain owner execution for private settings/audit rows.
do $$ declare v text; definition text; begin
 foreach v in array array['signal_stats','results_scope','results_equity_curve','results_summary','signal_history',
   'journal_view','journal_summary','rule_lessons_current','results_strict','live_record'] loop
   definition:=rtrim(pg_get_viewdef(('public.'||v)::regclass,true),E';\n ');
   execute format('create or replace view public.%I with (security_barrier=true) as select * from (%s) guarded where (select public.terms_eligible())',v,definition);
   if v not in ('results_strict','live_record','signal_history') then execute format('alter view public.%I set (security_invoker=true)',v); end if;
 end loop;
 -- Preserve the existing business query, but check eligibility before entering it.
 definition:=pg_get_functiondef('public.quiet_market_summary()'::regprocedure);
 if strpos(definition,'if uid is null then raise exception ''Not signed in''; end if;')=0 then raise exception 'unexpected_quiet_market_summary'; end if;
 definition:=replace(definition,'if uid is null then raise exception ''Not signed in''; end if;',
   'if uid is null then raise exception ''Not signed in''; end if; if not public.terms_eligible() then raise exception ''terms_required''; end if;');
 execute definition;
end $$;
alter function public.quiet_market_summary() volatile;
alter function public.quiet_market_summary() set search_path=pg_catalog,public,pg_temp;

-- DOON-103 workers already own the shared send gate before taking row locks.
-- Add the terms gate next, then preserve all registration and receipt evidence.
do $$ declare definition text; guard text:='if not pg_try_advisory_xact_lock(hashtext(''doon.expo.send'')) then return 0; end if;'; begin
 definition:=pg_get_functiondef('public.submit_ready_pushes()'::regprocedure);
 if strpos(definition,guard)=0 or strpos(definition,'case when t.id is null or t.expires_at is null then')=0 then raise exception 'unexpected_push_submit'; end if;
 definition:=replace(definition,guard,guard||E'\n perform public.lock_terms_shared();');
 definition:=replace(definition,'case when t.id is null or t.expires_at is null then',
   'case when not public.terms_eligible_for(d.user_id) then ''terms_required'' when t.id is null or t.expires_at is null then');
 definition:=replace(definition,'expired_ids uuid[]; changed_ids uuid[];', 'expired_ids uuid[]; changed_ids uuid[]; terms_ids uuid[];');
 definition:=replace(definition,'array_agg(id) filter (where failure=''registration_changed'')',
   'array_agg(id) filter (where failure=''registration_changed''), array_agg(id) filter (where failure=''terms_required'')');
 definition:=replace(definition,'into ids,messages,expired_ids,changed_ids from checked;', 'into ids,messages,expired_ids,changed_ids,terms_ids from checked;');
 definition:=replace(definition,'error=case when id=any(expired_ids)', 'error=case when id=any(terms_ids) then ''terms_required'' when id=any(expired_ids)');
 definition:=replace(definition,'where id=any(expired_ids) or id=any(changed_ids);', 'where id=any(expired_ids) or id=any(changed_ids) or id=any(terms_ids);');
 execute definition;
 definition:=pg_get_functiondef('public.dispatch_pending_pushes()'::regprocedure);
 if strpos(definition,guard)=0 or strpos(definition,'insert into push_deliveries(log_id')=0 then raise exception 'unexpected_push_dispatch'; end if;
 definition:=replace(definition,guard,guard||E'\n perform public.lock_terms_shared();');
 definition:=replace(definition,'insert into push_deliveries(log_id',
   E'if not public.terms_eligible_for(job.user_id) then\n update public.notification_log set status=''skipped'',error=''terms_required'' where id=job.id;\n continue; end if;\n insert into push_deliveries(log_id');
 execute definition;
end $$;

-- This bootstrap table contains no product rows; clients can observe version activation before acceptance.
alter publication supabase_realtime add table public.app_flags;
