-- Take the same transaction lock before any candidate row lock, including nested auto-publication.
create or replace function approve_candidate(p_id uuid, p_reviewer text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c signal_candidates;
  a assets;
  latest numeric;
  max_drift numeric;
begin
  perform pg_advisory_xact_lock(hashtext('doon.signal_publication'));
  select * into c from signal_candidates
  where id = p_id and status = 'pending' and vetted_at is not null and published_signal_id is null for update;
  if not found then raise exception 'candidate % is not waiting for review', p_id; end if;

  select * into a from assets where id = c.asset_id;
  select close into latest from candles
  where asset_id = c.asset_id and timeframe = c.timeframe and is_final
  order by open_time desc limit 1;

  max_drift := coalesce(vet_setting('max_price_drift_atr', a.asset_class), 0.5);
  if latest is not null and c.atr is not null and c.atr > 0 and abs(latest - c.entry_price) > max_drift * c.atr then
    raise exception 'cannot approve %: latest final candle (%) is more than % ATR from entry (%)', p_id, latest, max_drift, c.entry_price;
  end if;

  update signal_candidates set status = 'accepted', reviewed_by = p_reviewer, reviewed_at = now()
  where id = p_id;
end $$;

create or replace function reject_candidate(p_id uuid, p_reviewer text, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtext('doon.signal_publication'));
  update signal_candidates set status = 'rejected', reviewed_by = p_reviewer, reviewed_at = now(), rejection_reason = 'reviewer: ' || p_reason
  where id = p_id and status in ('pending', 'accepted') and published_signal_id is null;
  if not found then raise exception 'candidate % cannot be rejected', p_id; end if;
end $$;

create or replace function vet_pending() returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c record;
  why text;
  passed int := 0;
  auto_pub boolean;
begin
  perform pg_advisory_xact_lock(hashtext('doon.signal_publication'));
  auto_pub := vet_setting_bool('auto_publish');
  for c in select id from signal_candidates where status = 'pending' and vetted_at is null and rule is not null
    and published_signal_id is null order by created_at, id for update loop
    why := vet_candidate(c.id);
    if why is null then
      if auto_pub then
        update signal_candidates set status = 'accepted', reviewed_by = 'auto_vetter', reviewed_at = now(),
          vetted_at = now(), vet_notes = jsonb_build_object('result', 'passed', 'auto_published', true)
        where id = c.id;
      else
        update signal_candidates set vetted_at = now(), vet_notes = jsonb_build_object('result', 'passed')
        where id = c.id;
      end if;
      passed := passed + 1;
    else
      update signal_candidates set status = 'rejected', rejection_reason = why, vetted_at = now(),
        vet_notes = jsonb_build_object('result', 'rejected', 'reason', why)
      where id = c.id;
    end if;
  end loop;

  if auto_pub and passed > 0 then
    perform publish_approved();
  end if;

  return passed;
end $$;

create or replace function publish_approved() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c record; a assets; sid uuid; src uuid; made int := 0; why text; risk numeric;
  active_n bigint; class_dir_n bigint; class_hour_n bigint; class_day_n bigint;
begin
  -- Waiting on an advisory lock does not refresh a repeatable-read snapshot.
  if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
    raise exception 'publication requires a read committed transaction' using errcode = '25000';
  end if;
  perform pg_advisory_xact_lock(hashtext('doon.signal_publication'));
  select id into src from sources where name = 'Doon rules' limit 1;
  for c in select * from signal_candidates where status = 'accepted' and published_signal_id is null order by reviewed_at, id for update loop
    select * into a from assets where id = c.asset_id;
    why := publish_gate(c.id);
    if why is null then
      if exists (select 1 from signals s where s.asset_id = c.asset_id and not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit')) then
        why := 'an active signal already exists on this asset';
      elsif exists (select 1 from signals s where s.asset_id = c.asset_id and not s.is_sample
                    and s.published_at > now() - make_interval(hours => vet_setting('cooldown_hours', a.asset_class)::int)) then
        why := 'asset is in its cooldown period after its last signal';
      else
        select count(*) filter (where s.status in ('active', 'tp1_hit', 'tp2_hit')),
               count(*) filter (where sa.asset_class = a.asset_class and s.direction = c.direction and s.status in ('active', 'tp1_hit', 'tp2_hit')),
               count(*) filter (where sa.asset_class = a.asset_class and s.published_at >= date_trunc('hour', now())),
               count(*) filter (where sa.asset_class = a.asset_class and s.published_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC')
          into active_n, class_dir_n, class_hour_n, class_day_n
          from signals s join assets sa on sa.id = s.asset_id
          where not s.is_sample and (s.status in ('active', 'tp1_hit', 'tp2_hit')
                                    or s.published_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
                                    or s.published_at >= date_trunc('hour', now()));
        if active_n >= vet_setting('max_active_signals', a.asset_class) then
          why := 'the maximum number of active signals is reached';
        elsif class_dir_n >= vet_setting('max_active_per_class_dir', a.asset_class) then
          why := 'max active signals for ' || a.asset_class || ' ' || c.direction || ' reached';
        elsif class_hour_n >= vet_setting('max_published_per_class_hour', a.asset_class) then
          why := 'max new published signals per hour for ' || a.asset_class || ' reached';
        elsif class_day_n >= vet_setting('max_published_per_class_day', a.asset_class) then
          why := 'daily limit of new ' || a.asset_class || ' signals reached';
        end if;
      end if;
    end if;
    if why is not null then
      update signal_candidates set status = 'rejected', rejection_reason = 'not published: ' || why where id = c.id;
      continue;
    end if;
    risk := abs(c.entry_price - c.stop_loss);
    insert into signals (asset_id, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, reward_to_risk, reason, reason_beginner, reason_version,
                         status, is_sample, candidate_id, rule, published_at, expires_at)
    values (c.asset_id, c.direction, c.timeframe, c.entry_price, c.stop_loss, c.tp1, c.tp2, c.tp3,
            round(abs(c.tp2 - c.entry_price) / risk, 2), c.rationale, c.rationale_beginner,
            null, 'active', false, c.id, c.rule, now(),
            now() + tf_interval(c.timeframe) * vet_setting('signal_lifetime_bars', a.asset_class))
    returning id into sid;
    insert into signal_events (signal_id, kind, price, note) values (sid, 'published', c.entry_price, 'Approved by ' || coalesce(c.reviewed_by, 'a reviewer'));
    insert into signal_sources (signal_id, source_id) values (sid, src) on conflict do nothing;
    update signal_candidates set published_signal_id = sid
      where id = c.id and status = 'accepted' and published_signal_id is null;
    if not found then raise exception 'could not link published candidate %', c.id; end if;
    made := made + 1;
  end loop;
  return made;
end $$;
