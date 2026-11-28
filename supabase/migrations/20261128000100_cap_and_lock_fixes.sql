-- 1. The vetter approves a whole batch before the publisher runs, so each candidate saw the same published count and the
--    hourly, daily and direction limits could be exceeded by the size of the batch (13 crypto signals against a limit of 12).
--    Approved-but-unpublished candidates now count towards the limits, and block a second signal on the same asset.
do $$
declare def text;
begin
  select pg_get_functiondef('public.vet_candidate(uuid)'::regprocedure) into def;
  if def not like '%queued_n%' then
    def := regexp_replace(def, 'class_day_n int;', 'class_day_n int; queued_n int;', 'i');
    def := regexp_replace(def, 'SELECT count\(\*\) INTO active_n',
      'IF EXISTS (SELECT 1 FROM signal_candidates q WHERE q.asset_id = c.asset_id AND q.id <> c.id AND q.status = ''accepted'' AND q.published_signal_id IS NULL) THEN RETURN ''this asset already has a signal about to be published''; END IF; SELECT count(*) INTO active_n', 'i');
    def := regexp_replace(def, 'IF class_dir_n >= ',
      'class_dir_n := class_dir_n + (SELECT count(*) FROM signal_candidates q JOIN assets qa ON qa.id = q.asset_id WHERE q.id <> c.id AND q.status = ''accepted'' AND q.published_signal_id IS NULL AND qa.asset_class = a.asset_class AND q.direction = c.direction); IF class_dir_n >= ', 'i');
    def := regexp_replace(def, 'IF class_hour_n >= ',
      'SELECT count(*) INTO queued_n FROM signal_candidates q JOIN assets qa ON qa.id = q.asset_id WHERE q.id <> c.id AND q.status = ''accepted'' AND q.published_signal_id IS NULL AND qa.asset_class = a.asset_class; class_hour_n := class_hour_n + queued_n; IF class_hour_n >= ', 'i');
    def := regexp_replace(def, 'IF class_day_n >= ', 'class_day_n := class_day_n + queued_n; IF class_day_n >= ', 'i');
    execute def;
  end if;
end $$;

-- 2. track_outcomes and check_live_entries both update signals every minute and occasionally deadlocked (3 failed runs in a
--    day). They now take the same lock first, so one waits for the other instead of crossing.
do $$
declare f text; def text;
begin
  foreach f in array array['public.track_outcomes()', 'public.check_live_entries()'] loop
    select pg_get_functiondef(f::regprocedure) into def;
    if def not like '%doon.signal_outcomes%' then
      def := regexp_replace(def, E'\nbegin\n', E'\nbegin\n  perform pg_advisory_xact_lock(hashtext(''doon.signal_outcomes''));\n', 'i');
      execute def;
    end if;
  end loop;
end $$;
