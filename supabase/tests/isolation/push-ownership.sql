-- Run on a disposable, socket-only migrated database with synthetic data.
begin;
do $$ begin
 if current_database() !~ '^doon_103_' or inet_server_addr() is not null or current_setting('listen_addresses')<>'' then
   raise exception 'expected isolated socket-only test target'; end if;
end $$;
insert into auth.users(id) values(md5('owner-a')::uuid),(md5('owner-b')::uuid);
create temporary table client_state(label text primary key, credential jsonb, request uuid, bound uuid);
grant select,insert,update on client_state to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub',md5('owner-a')::uuid::text,true);
insert into client_state values('a',new_push_installation());
select set_config('request.jwt.claim.sub',md5('owner-b')::uuid::text,true);
insert into client_state values('b',new_push_installation());
-- Simulate B knowing the address but lacking the challenge sent to A's endpoint.
update client_state set request=begin_push_enrollment((credential->>'installation')::uuid,credential->>'capability',
 (credential->>'generation')::uuid,'ExpoPushToken[ownership]','ios') where label='b';
do $$ declare b client_state; begin
 select * into b from client_state where label='b';
 begin perform complete_push_enrollment((b.credential->>'installation')::uuid,b.credential->>'capability',
   (b.credential->>'generation')::uuid,b.request,'ExpoPushToken[ownership]','guessed');
   assert false; exception when raise_exception then assert sqlerrm='verification rejected'; end;
 assert not has_function_privilege(current_user,'reserve_push_challenge(uuid,uuid,text,text)','execute');
 assert not has_table_privilege(current_user,'push_tokens','INSERT,UPDATE,DELETE');
end $$;
select set_config('request.jwt.claim.sub',md5('owner-a')::uuid::text,true);
update client_state set request=begin_push_enrollment((credential->>'installation')::uuid,credential->>'capability',
 (credential->>'generation')::uuid,'ExpoPushToken[ownership]','ios') where label='a';
reset role;
do $$ declare a client_state; begin
 select * into a from client_state where label='a';
 assert reserve_push_challenge(a.request,md5('owner-a')::uuid,'ExpoPushToken[ownership]',encode(sha256(convert_to('mock-endpoint-proof','UTF8')),'hex'));
 assert not reserve_push_challenge(a.request,md5('owner-a')::uuid,'ExpoPushToken[ownership]',repeat('a',64));
end $$;
set local role authenticated;
do $$ declare a client_state; b client_state; g uuid; begin
 select * into a from client_state where label='a'; select * into b from client_state where label='b';
 perform set_config('request.jwt.claim.sub',md5('owner-b')::uuid::text,true);
 begin perform complete_push_enrollment((a.credential->>'installation')::uuid,a.credential->>'capability',
   (a.credential->>'generation')::uuid,a.request,'ExpoPushToken[ownership]','mock-endpoint-proof');
   assert false; exception when raise_exception then assert sqlerrm='verification rejected'; end;
 perform set_config('request.jwt.claim.sub',md5('owner-a')::uuid::text,true);
 begin perform complete_push_enrollment((a.credential->>'installation')::uuid,b.credential->>'capability',
   (a.credential->>'generation')::uuid,a.request,'ExpoPushToken[ownership]','mock-endpoint-proof');
   assert false; exception when raise_exception then assert sqlerrm='installation proof rejected'; end;
 g:=complete_push_enrollment((a.credential->>'installation')::uuid,a.credential->>'capability',
   (a.credential->>'generation')::uuid,a.request,'ExpoPushToken[ownership]','mock-endpoint-proof');
 update client_state set bound=g where label='a';
 assert (select count(*)=1 from push_tokens where id=g and expires_at>now());
 assert push_binding_ack((a.credential->>'installation')::uuid,a.credential->>'capability',
   (a.credential->>'generation')::uuid,a.request::text)=g;
 begin perform complete_push_enrollment((a.credential->>'installation')::uuid,a.credential->>'capability',
   (a.credential->>'generation')::uuid,a.request,'ExpoPushToken[ownership]','mock-endpoint-proof');
   assert false; exception when raise_exception then assert sqlerrm='verification rejected'; end;
 begin perform revoke_push_binding((a.credential->>'installation')::uuid,a.credential->>'capability',(a.credential->>'generation')::uuid);
   assert false; exception when raise_exception then assert sqlerrm='stale generation'; end;
end $$;
reset role;
-- Mocks the trusted transport. No application role receives the verification code.
create function pg_temp.verify_as(label_name text, account_name text, token_name text) returns uuid language plpgsql as $$
declare a client_state; expected uuid; challenge uuid; proof text:=gen_random_uuid()::text; g uuid;
begin
 select * into a from client_state where label=label_name; expected:=coalesce(a.bound,(a.credential->>'generation')::uuid);
 perform set_config('request.jwt.claim.sub',md5(account_name)::uuid::text,true);
 challenge:=begin_push_enrollment((a.credential->>'installation')::uuid,a.credential->>'capability',expected,token_name,'ios');
 assert reserve_push_challenge(challenge,auth.uid(),token_name,encode(sha256(convert_to(proof,'UTF8')),'hex'));
 g:=complete_push_enrollment((a.credential->>'installation')::uuid,a.credential->>'capability',expected,challenge,token_name,proof);
 update client_state set bound=g where label=label_name;
 return g;
end $$;
do $$ declare a client_state; g uuid; newer uuid; expired uuid; begin
 select * into a from client_state where label='a';
 -- A valid challenge for a different installation still cannot displace a live binding.
 update push_challenges set closed=true where installation=(select (credential->>'installation')::uuid from client_state where label='b');
 begin perform pg_temp.verify_as('b','owner-b','ExpoPushToken[ownership]'); assert false;
 exception when raise_exception then assert sqlerrm='installation continuity required'; end;
 g:=pg_temp.verify_as('a','owner-b','ExpoPushToken[ownership]');
 newer:=pg_temp.verify_as('a','owner-a','ExpoPushToken[rotated]');
 assert g<>newer and newer<>a.bound;
 assert not exists(select from push_tokens where token='ExpoPushToken[ownership]');
 expired:=begin_push_enrollment((a.credential->>'installation')::uuid,a.credential->>'capability',newer,'ExpoPushToken[next]','ios');
 assert reserve_push_challenge(expired,auth.uid(),'ExpoPushToken[next]',encode(sha256(convert_to('rotation-proof','UTF8')),'hex'));
 begin
   perform complete_push_enrollment((a.credential->>'installation')::uuid,a.credential->>'capability',newer,expired,'ExpoPushToken[next]','old-proof');
   assert false; exception when raise_exception then assert sqlerrm='verification rejected'; end;
 assert exists(select from push_tokens where id=newer and token='ExpoPushToken[rotated]');
 update push_challenges set deadline=now()-interval '1 minute' where id=expired;
 assert not reserve_push_challenge(expired,auth.uid(),'ExpoPushToken[next]',repeat('b',64));
 begin
   perform complete_push_enrollment((a.credential->>'installation')::uuid,a.credential->>'capability',newer,expired,'ExpoPushToken[next]','rotation-proof');
   assert false; exception when raise_exception then assert sqlerrm='verification rejected'; end;
 for n in 1..8 loop
   begin perform begin_push_enrollment((a.credential->>'installation')::uuid,a.credential->>'capability',newer,'ExpoPushToken[flood'||n||']','ios');
   exception when raise_exception then assert sqlerrm='verification rate limited'; exit; end;
   assert n<8, 'reservations must be bounded';
 end loop;
 perform accept_terms((select value from app_flags where key='terms_version'));
 update push_tokens set expires_at=clock_timestamp()-interval '1 second' where id=newer;
 insert into notification_log(user_id,status,kind) values(auth.uid(),'pending','new_signal');
 assert dispatch_pending_pushes()=0;
 assert not exists(select from push_deliveries where registration_id=newer);
 delete from auth.users where id=md5('owner-a')::uuid;
 assert not exists(select from push_tokens where id=newer);
 assert exists(select from push_challenges where id=expired and owner_id is null);
end $$;
-- Model the signed-out installation retaining only its own acknowledged capability.
do $$ begin perform pg_temp.verify_as('b','owner-b','ExpoPushToken[logout]'); end $$;
create temporary table offline_device as select credential,bound from client_state where label='b';
grant select on offline_device to anon;
select set_config('request.jwt.claim.sub','',true);
set local role anon;
do $$ declare d offline_device; released uuid; begin
  select * into strict d from offline_device;
  assert auth.uid() is null;
  assert not has_function_privilege(current_user,'new_push_installation()','execute');
  begin
    perform revoke_push_binding((d.credential->>'installation')::uuid,'wrong',d.bound);
    assert false; exception when raise_exception then assert sqlerrm='installation proof rejected'; end;
  released:=revoke_push_binding((d.credential->>'installation')::uuid,d.credential->>'capability',d.bound);
  assert released<>d.bound;
  assert revoke_push_binding((d.credential->>'installation')::uuid,d.credential->>'capability',d.bound)=released;
end $$;
reset role;
do $$ begin assert not exists(select from push_tokens where token='ExpoPushToken[logout]'); end $$;
rollback;
