setup {
 do $$ begin
   if current_database() !~ '^doon_105_case_[0-9]+$' or inet_server_addr() is not null or current_setting('listen_addresses')<>'' or exists(select from pipeline_runs) then raise exception 'isolated replay required'; end if;
 end $$;
 insert into pipeline_runs(id) values(md5('first')::uuid),(md5('second')::uuid),(md5('third')::uuid);
}
teardown { delete from pipeline_runs; }
session a
step acquire { begin; do $$ begin assert pipeline_start(md5('first')::uuid); end $$; }
step commit_a { commit; }
step expire { update pipeline_runs set lease_until=now()-interval '1 second' where id=md5('first')::uuid; }
step hold_write {
 begin;
 select set_config('request.headers',jsonb_build_object('x-doon-run',md5('first')::uuid)::text,true);
 update market_context set fetched_at=fetched_at where false;
}
step short_lease { update pipeline_runs set lease_until=clock_timestamp()+interval '2 seconds' where id=md5('first')::uuid; }
step pass_expiry { select pg_sleep(3); }
step stale { do $$ begin
 assert pipeline_finish(md5('first')::uuid,jsonb_build_object())='lease_lost';
 perform set_config('request.headers',jsonb_build_object('x-doon-run',md5('first')::uuid)::text,true);
 begin update market_context set fetched_at=fetched_at where false; raise exception 'stale write permitted';
 exception when raise_exception then assert sqlerrm='pipeline lease unavailable'; end;
 perform set_config('request.headers','',true);
 update market_context set fetched_at=fetched_at where false;
 assert not pipeline_stage(md5('first')::uuid,'collect_candidates');
 assert exists(select from pipeline_runs where id=md5('third')::uuid and outcome='running');
 end $$; }
session b
step overlap { do $$ begin assert not pipeline_start(md5('second')::uuid); end $$; }
step takeover { do $$ begin
 assert pipeline_start(md5('third')::uuid);
 assert exists(select from pipeline_runs where id=md5('second')::uuid and outcome='skipped_overlap');
 end $$; }
permutation acquire overlap commit_a expire takeover stale
permutation acquire overlap commit_a short_lease hold_write pass_expiry takeover commit_a stale
