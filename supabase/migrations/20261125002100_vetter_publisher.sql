-- Vetter, approval gate and publisher (Part B, steps 2 to 4).
-- Candidate life: collected (pending) -> vetted (vetted_at set) -> approved by a person (accepted) -> published.
-- A candidate can be rejected, with a reason, at any step. Nothing reaches users without a person approving it.

create function vet_setting(p_key text, p_class asset_class) returns numeric
language sql stable security definer set search_path = public as $$
  select value::numeric from vetting_settings where key = p_key and (asset_class = p_class or asset_class is null)
  order by asset_class nulls last limit 1
$$;

-- Returns why a candidate fails, or null when it passes every check.
create function vet_candidate(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  c signal_candidates;
  a assets;
  risk numeric; rr numeric; stop_atr numeric; latest numeric; active_n int;
begin
  select * into c from signal_candidates where id = p_id;
  select * into a from assets where id = c.asset_id;
  if a.id is null then return 'asset not found'; end if;
  if now() > c.candle_open_time + tf_interval(c.timeframe) * (1 + vet_setting('max_candidate_age_bars', a.asset_class)) then
    return 'candidate is too old: its candle closed more than ' || vet_setting('max_candidate_age_bars', a.asset_class) || ' bars ago';
  end if;
  if a.is_stale then return 'asset data is stale: ' || coalesce(a.stale_reason, 'unknown'); end if;
  if not market_open_at(a.asset_class::text, a.kind, now()) then return 'market is closed'; end if;

  risk := abs(c.entry_price - c.stop_loss);
  if risk = 0 then return 'stop loss equals entry'; end if;
  rr := abs(c.tp2 - c.entry_price) / risk;
  if rr < vet_setting('min_reward_to_risk_tp2', a.asset_class) then
    return 'reward to risk at TP2 is ' || round(rr, 2) || ', below the minimum ' || vet_setting('min_reward_to_risk_tp2', a.asset_class);
  end if;
  stop_atr := risk / nullif(c.atr, 0);
  if stop_atr is null or stop_atr < vet_setting('min_stop_atr', a.asset_class) or stop_atr > vet_setting('max_stop_atr', a.asset_class) then
    return 'stop distance is ' || coalesce(round(stop_atr, 2)::text, 'unknown') || ' ATR, outside the allowed range';
  end if;

  if exists (select 1 from signals s where s.asset_id = c.asset_id and not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit')) then
    return 'an active signal already exists on this asset (same or opposite direction)';
  end if;
  if exists (select 1 from signals s where s.asset_id = c.asset_id and not s.is_sample
             and s.published_at > now() - make_interval(hours => vet_setting('cooldown_hours', a.asset_class)::int)) then
    return 'asset is in its cooldown period';
  end if;
  select count(*) into active_n from signals s where not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit');
  if active_n >= vet_setting('max_active_signals', a.asset_class) then return 'the maximum number of active signals is reached'; end if;

  select close into latest from candles where asset_id = c.asset_id and timeframe = c.timeframe and is_final order by open_time desc limit 1;
  if latest is not null and abs(latest - c.entry_price) > vet_setting('max_price_drift_atr', a.asset_class) * c.atr then
    return 'price has moved more than ' || vet_setting('max_price_drift_atr', a.asset_class) || ' ATR away from the entry';
  end if;
  if exists (select 1 from signal_candidates o where o.asset_id = c.asset_id and o.id <> c.id and o.vetted_at is not null
             and o.status in ('pending', 'accepted') and o.published_signal_id is null) then
    return 'another candidate on this asset is already waiting for review';
  end if;
  return null;
end $$;

create function vet_pending() returns int
language plpgsql security definer set search_path = public as $$
declare c record; why text; passed int := 0;
begin
  for c in select id from signal_candidates where status = 'pending' and vetted_at is null and rule is not null order by created_at loop
    why := vet_candidate(c.id);
    if why is null then
      update signal_candidates set vetted_at = now(), vet_notes = jsonb_build_object('result', 'passed') where id = c.id;
      passed := passed + 1;
    else
      update signal_candidates set status = 'rejected', rejection_reason = why, vetted_at = now(), vet_notes = jsonb_build_object('result', 'rejected', 'reason', why) where id = c.id;
    end if;
  end loop;
  return passed;
end $$;

-- What a person sees when deciding.
create view review_queue as
  select c.id, a.symbol, c.timeframe, c.direction, c.rule, c.entry_price, c.stop_loss, c.tp1, c.tp2, c.tp3,
         round(abs(c.tp2 - c.entry_price) / nullif(abs(c.entry_price - c.stop_loss), 0), 2) as reward_to_risk_tp2,
         c.rationale, c.candle_open_time, c.vetted_at
  from signal_candidates c join assets a on a.id = c.asset_id
  where c.status = 'pending' and c.vetted_at is not null and c.published_signal_id is null
  order by c.vetted_at;

create function approve_candidate(p_id uuid, p_reviewer text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update signal_candidates set status = 'accepted', reviewed_by = p_reviewer, reviewed_at = now()
  where id = p_id and status = 'pending' and vetted_at is not null and published_signal_id is null;
  if not found then raise exception 'candidate % is not waiting for review', p_id; end if;
end $$;

create function reject_candidate(p_id uuid, p_reviewer text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update signal_candidates set status = 'rejected', reviewed_by = p_reviewer, reviewed_at = now(), rejection_reason = 'reviewer: ' || p_reason
  where id = p_id and status in ('pending', 'accepted') and published_signal_id is null;
  if not found then raise exception 'candidate % cannot be rejected', p_id; end if;
end $$;

-- Publisher: approved candidates become active signals. Checks that could have changed since approval are repeated.
create function publish_approved() returns int
language plpgsql security definer set search_path = public as $$
declare
  c record; a assets; sid uuid; src uuid; made int := 0; why text; risk numeric;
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
    end if;
    if why is not null then
      update signal_candidates set status = 'rejected', rejection_reason = 'not published: ' || why where id = c.id;
      continue;
    end if;
    risk := abs(c.entry_price - c.stop_loss);
    begin
      insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, reward_to_risk, reason, reason_beginner,
                           status, is_sample, candidate_id, rule, published_at, expires_at)
      values (c.asset_id, c.direction, c.timeframe, c.entry_price, c.stop_loss, c.tp1, c.tp2, c.tp3,
              round(abs(c.tp2 - c.entry_price) / risk, 2), c.rationale, c.rationale_beginner,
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
end $$;

revoke all on function vet_setting(text, asset_class), vet_candidate(uuid), vet_pending(), approve_candidate(uuid, text),
  reject_candidate(uuid, text, text), publish_approved() from public, anon, authenticated;
revoke all on review_queue from anon, authenticated;

select cron.schedule('vet-candidates', '1-59/5 * * * *', $$select vet_pending()$$);
select cron.schedule('publish-approved', '* * * * *', $$select publish_approved()$$);
