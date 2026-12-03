-- Restores publish_approved() exactly as it was in production before this change and removes the gate and its settings.
create or replace function public.publish_approved()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  c record; a assets; sid uuid; src uuid; made int := 0; why text; risk numeric;
  class_dir_n int; class_hour_n int;
begin
  select id into src from sources where name = 'Doon rules' limit 1;
  for c in select * from signal_candidates where status = 'accepted' and published_signal_id is null order by reviewed_at loop
    select * into a from assets where id = c.asset_id;
    why := null;
    if now() > c.candle_open_time + tf_interval(c.timeframe) * (1 + vet_setting('max_candidate_age_bars', a.asset_class)) then
      why := 'approved too late: the setup is out of date';
    elsif a.is_stale then why := 'asset data is stale';
    elsif exists (select 1 from signals s where s.asset_id = c.asset_id and not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit')) then
      why := 'an active signal already exists on this asset';
    else
      select count(*) into class_dir_n from signals s join assets sa on sa.id = s.asset_id
      where not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit')
        and sa.asset_class = a.asset_class and s.direction = c.direction;
      if class_dir_n >= vet_setting('max_active_per_class_dir', a.asset_class) then
        why := 'max active signals for ' || a.asset_class || ' ' || c.direction || ' reached';
      else
        select count(*) into class_hour_n from signals s join assets sa on sa.id = s.asset_id
        where not s.is_sample and sa.asset_class = a.asset_class and s.published_at >= date_trunc('hour', now());
        if class_hour_n >= vet_setting('max_published_per_class_hour', a.asset_class) then
          why := 'max new published signals per hour for ' || a.asset_class || ' reached';
        end if;
      end if;
    end if;
    if why is not null then
      update signal_candidates set status = 'rejected', rejection_reason = 'not published: ' || why where id = c.id;
      continue;
    end if;
    risk := abs(c.entry_price - c.stop_loss);
    begin
      insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, reward_to_risk, reason, reason_beginner, reason_version,
                           status, is_sample, candidate_id, rule, published_at, expires_at)
      values (c.asset_id, c.direction, c.timeframe, c.entry_price, c.stop_loss, c.tp1, c.tp2, c.tp3,
              round(abs(c.tp2 - c.entry_price) / risk, 2), c.rationale, c.rationale_beginner,
              null,
              'active', false, c.id, c.rule, now(),
              now() + tf_interval(c.timeframe) * vet_setting('signal_lifetime_bars', a.asset_class))
      returning id into sid;
    exception when others then
      update signal_candidates set status = 'rejected', rejection_reason = 'not published: ' || sqlerrm where id = c.id;
      continue;
    end;
    insert into signal_events (signal_id, kind, price, note) values (sid, 'published', c.entry_price, 'Approved by ' || coalesce(c.reviewed_by, 'a reviewer'));
    insert into signal_sources (signal_id, source_id) values (sid, src) on conflict do nothing;
    update signal_candidates set published_signal_id = sid where id = c.id;
    made := made + 1;
  end loop;
  return made;
end $function$
;
drop function if exists publish_gate(uuid);
delete from vetting_settings where key in ('max_publish_delay_fraction', 'live_quote_max_age_minutes', 'max_candle_jump_atr', 'max_level_deviation',
  'rule_enabled:ema_cross', 'rule_enabled:breakout', 'timeframe_enabled:1h', 'timeframe_enabled:4h', 'timeframe_enabled:1d');
