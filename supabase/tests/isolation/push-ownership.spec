# Each permutation uses a fresh clone of a socket-only, network-isolated database.
setup {
  do $$ begin
    assert current_database() ~ '^doon_103_case_[0-9]+$' and inet_server_addr() is null and current_setting('listen_addresses')='';
  end $$;
  insert into auth.users(id) values(md5('cap-user')::uuid),(md5('other-user')::uuid);
  create table ownership_case(n int primary key, client jsonb, request uuid, who uuid, endpoint text);
  do $$ declare user_id uuid; client jsonb; token text; request uuid; begin
    for n in 1..8 loop
      user_id:=md5(case when n=8 then 'other-user' else 'cap-user' end)::uuid;
      perform set_config('request.jwt.claim.sub',user_id::text,true);
      client:=new_push_installation();
      token:='ExpoPushToken[case'||least(n,7)||']';
      if n=7 then delete from push_challenges where closed; end if;
      request:=begin_push_enrollment((client->>'installation')::uuid,client->>'capability',(client->>'generation')::uuid,token,'ios');
      assert reserve_push_challenge(request,user_id,token,encode(sha256(convert_to('mock','UTF8')),'hex'));
      insert into ownership_case values(n,client,request,user_id,token);
      if n<=4 then
        perform complete_push_enrollment((client->>'installation')::uuid,client->>'capability',(client->>'generation')::uuid,request,token,'mock');
      end if;
    end loop;
  end $$;
  create function finish_case(i int, outcome text) returns void language plpgsql as $$
  declare c ownership_case; begin
    select * into strict c from ownership_case where n=i;
    perform set_config('request.jwt.claim.sub',c.who::text,true);
    begin
      perform complete_push_enrollment((c.client->>'installation')::uuid,c.client->>'capability',(c.client->>'generation')::uuid,c.request,c.endpoint,'mock');
      assert outcome='ok';
    exception when raise_exception then assert sqlerrm=outcome; end;
  end $$;
}
session a
step hold { begin; }
step fifth { select finish_case(5,'ok'); }
step first_owner { select finish_case(7,'ok'); }
step commit_a { commit; }
step refresh_at_cap {
  do $$ declare c ownership_case; g uuid; r uuid; begin
    select * into c from ownership_case where n=5;
    perform set_config('request.jwt.claim.sub',c.who::text,true);
    select id into strict g from push_tokens where token=c.endpoint;
    r:=begin_push_enrollment((c.client->>'installation')::uuid,c.client->>'capability',g,c.endpoint,'ios');
    assert reserve_push_challenge(r,c.who,c.endpoint,encode(sha256(convert_to('renew','UTF8')),'hex'));
    assert complete_push_enrollment((c.client->>'installation')::uuid,c.client->>'capability',g,r,c.endpoint,'renew')<>g;
    assert (select count(*)=5 from push_tokens where user_id=c.who);
  end $$;
}
session b
step cap { select finish_case(6,'device limit'); }
step duplicate { select finish_case(5,'verification rejected'); }
step other_owner { select finish_case(8,'installation continuity required'); }
permutation hold fifth cap commit_a refresh_at_cap
permutation hold fifth duplicate commit_a
permutation hold first_owner other_owner commit_a
