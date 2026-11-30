-- "No signals today, and why": what the rules did in the last 24 hours for the signed-in person's markets, in plain categories.
-- Rule names, rejection texts and ids never leave the database: the answer carries only counts and these category ids:
--   too_close  another idea on the same asset is already open, waiting, or at its limit of open ideas
--   recent     the asset had a signal a short while ago
--   limit      the limit of new signals for the hour or day was reached
--   late       the setup was found too late to be useful
--   closed     the market was closed
--   quality    anything else: it did not pass the quality checks
create function quiet_market_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  since timestamptz := now() - interval '24 hours';
  classes text[];
  checked_assets int;
  checked_timeframes int;
  found int;
  turned_down int;
  reasons jsonb;
  next_check timestamptz;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  select coalesce(array_agg(asset_class::text), '{}') into classes from user_markets where user_id = uid;

  select count(distinct c.asset_id), count(distinct c.timeframe) into checked_assets, checked_timeframes
  from candles c join assets a on a.id = c.asset_id
  where c.is_final and c.open_time > since and a.asset_class::text = any(classes);

  with mine as (
    select sc.status::text as status, sc.rejection_reason as why
    from signal_candidates sc join assets a on a.id = sc.asset_id
    where sc.created_at > since and a.asset_class::text = any(classes)
  ), sorted as (
    select case
      when why ~* 'active signal already exists|already has an open signal|about to be published|waiting for review|maximum number of active|max active signals' then 'too_close'
      when why ~* 'cooldown' then 'recent'
      when why ~* 'daily limit|max new published signals' then 'limit'
      when why ~* 'too old' then 'late'
      when why ~* 'market is closed' then 'closed'
      else 'quality' end as category
    from mine where status = 'rejected'
  )
  select (select count(*) from mine), (select count(*) from sorted),
         coalesce((select jsonb_agg(jsonb_build_object('category', category, 'count', n) order by n desc, category) from (select category, count(*) n from sorted group by category) g), '[]'::jsonb)
  into found, turned_down, reasons;

  -- the collector runs every five minutes, on the five
  next_check := date_trunc('hour', now()) + (floor(extract(minute from now()) / 5) + 1) * interval '5 minutes';

  return jsonb_build_object('assets_checked', checked_assets, 'timeframes_checked', checked_timeframes, 'setups_found', found,
                            'turned_down', turned_down, 'reasons', reasons, 'next_check_at', next_check);
end $$;
revoke all on function quiet_market_summary() from public, anon;
grant execute on function quiet_market_summary() to authenticated;
