# Fresh isolated migrated database for each permutation.
setup {
 do $$ begin assert inet_server_addr() is null and current_setting('listen_addresses')=''; end $$;
 insert into auth.users(id,raw_user_meta_data) values(md5('terms-concurrent')::uuid,jsonb_build_object('terms_version','2026-11-24'));
 insert into signals(id,asset_id,direction,timeframe,entry_price,stop_loss,tp1,status,is_sample,published_at)
 select md5('terms-concurrent-signal')::uuid,id,'buy','1h',100,90,120,'cancelled',true,now() from assets limit 1;
}
session user_session
setup { select set_config('request.jwt.claim.sub',md5('terms-concurrent')::uuid::text,false); set role authenticated; }
step begin_user { begin; }
step accept_old { select accept_terms('2026-11-24'); }
step write_old { insert into journal_entries(signal_id) values(md5('terms-concurrent-signal')::uuid); }
step commit_user { commit; }
step denied { do $$ begin assert not terms_eligible();
 begin insert into journal_entries(signal_id) values(md5('terms-concurrent-signal')::uuid); assert false; exception when insufficient_privilege then null; end;
 begin perform accept_terms('2026-11-24'); assert false; exception when raise_exception then assert sqlerrm='these terms are out of date; reload and try again'; end;
 end $$; }
session administrator
step begin_admin { begin; }
step activate { select activate_terms('concurrent-v2',(select jsonb_agg(jsonb_build_object('kind',kind,'title',title,'updated_label',updated_label,'sections',sections)) from current_legal())); }
step commit_admin { commit; }
permutation begin_user accept_old activate commit_user denied
permutation begin_user write_old activate commit_user denied
permutation begin_admin activate begin_user denied commit_admin commit_user
