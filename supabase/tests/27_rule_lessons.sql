-- test: every rule the collector can use has a lesson of 250 to 400 words
do $$
declare src text; m text[]; r text; n int; words int;
begin
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  insert into auth.users(id,raw_user_meta_data) values(auth.uid(),jsonb_build_object('terms_version',(select value from app_flags where key='terms_version')));
  -- The rules are the list the collector loops over: foreach rule_name in array array['a', 'b'] loop
  select p.prosrc into src from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'public' and p.prosrc like '%foreach rule_name in array array[%' limit 1;
  assert src is not null, 'the collector rule list could not be found';
  m := regexp_match(src, 'foreach rule_name in array array\[([^\]]*)\]');
  for r in select trim(both ' ''' from x) from unnest(string_to_array(m[1], ',')) x loop
    select count(*) into n from rule_lessons_current where rule = r;
    assert n = 1, 'the rule "' || r || '" is used by the collector but has no lesson';
    select array_length(regexp_split_to_array(trim(body), '\s+'), 1) into words from rule_lessons_current where rule = r;
    assert words between 250 and 400, 'the lesson for "' || r || '" has ' || words || ' words';
  end loop;
end $$;

-- test: every rule that ever published a signal has a lesson, and the lessons are read-only for the app
do $$
declare missing text;
begin
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  insert into auth.users(id,raw_user_meta_data) values(auth.uid(),jsonb_build_object('terms_version',(select value from app_flags where key='terms_version')));
  select string_agg(distinct s.rule, ', ') into missing from signals s where s.rule is not null and not exists (select 1 from rule_lessons_current l where l.rule = s.rule);
  assert missing is null, 'rules without a lesson: ' || missing;
  assert has_table_privilege('authenticated', 'rule_lessons_current', 'SELECT') and not has_table_privilege('authenticated', 'rule_lessons', 'INSERT'), 'read only';
  assert not has_table_privilege('anon', 'rule_lessons', 'SELECT'), 'closed to signed-out users';
  assert (select reading_minutes from rule_lessons_current where rule = 'ema_cross') >= 1, 'reading time is stored';
end $$;
