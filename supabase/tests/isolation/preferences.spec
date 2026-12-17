setup {
 do $$ begin if inet_server_addr() is not null or current_setting('listen_addresses')<>'' then raise exception 'isolated replay required'; end if; end $$;
 insert into auth.users(id) values(md5('pref-concurrent')::uuid);
}
teardown { delete from auth.users where id=md5('pref-concurrent')::uuid; }
session a
setup { select set_config('request.jwt.claim.sub',md5('pref-concurrent')::uuid::text,false); set role authenticated; }
step begin_a { begin; }
step first { do $$ begin assert account_preferences(jsonb_build_object('markets',jsonb_build_array('crypto')),0)->>'status'='success'; end $$; }
step commit_a { commit; }
session b
setup { select set_config('request.jwt.claim.sub',md5('pref-concurrent')::uuid::text,false); set role authenticated; }
step second { do $$ begin
 assert account_preferences(jsonb_build_object('markets',jsonb_build_array('forex')),0)->>'status'='conflict';
 assert account_preferences()->'snapshot'->'markets'=jsonb_build_array('crypto');
 end $$; }
permutation begin_a first second commit_a
