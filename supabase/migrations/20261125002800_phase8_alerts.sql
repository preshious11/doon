-- Phase 8 (Parts A & B): Alert detector, economic events calendar, and notification_log pending hook.
-- Zero provider calls: reads only from the candle store, assets, signals, and news_articles.

-- 1. Alert settings ---------------------------------------------------------
create table if not exists alert_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  value text not null,
  asset_class asset_class,
  description text not null,
  unique (key, asset_class)
);
alter table alert_settings enable row level security;
revoke all on alert_settings from anon, authenticated;

insert into alert_settings (key, value, asset_class, description) values
  ('notable_atr_mult', '2.0', null, '1h candle move >= this multiple of ATR(14) triggers a notable alert'),
  ('major_atr_mult', '3.0', null, '1h candle move >= this multiple of ATR(14) triggers a major alert (can break notable cooldown)'),
  ('min_pct_move', '4.0', 'crypto', 'Minimum 1h % move for crypto alerts'),
  ('min_pct_move', '0.8', 'forex', 'Minimum 1h % move for forex alerts'),
  ('min_pct_move', '3.0', 'stock', 'Minimum 1h % move for US stock alerts'),
  ('min_pct_move', '1.5', 'index', 'Minimum 1h % move for index proxy alerts'),
  ('min_pct_move', '2.0', 'commodity', 'Minimum 1h % move for commodity alerts'),
  ('cooldown_hours', '6', null, 'Per-asset alert cooldown in hours (major severity can override notable)'),
  ('max_alerts_per_hour', '6', null, 'Maximum user-facing alerts created per hour'),
  ('group_threshold', '3', null, 'If >= N assets in one class move the same direction in an hour, emit one grouped alert'),
  ('move_expiry_hours', '12', null, 'Hours until a sharp-move or grouped alert expires'),
  ('event_lead_minutes', '60', null, 'Minutes before a high-impact economic event to raise an alert'),
  ('event_expiry_after_minutes', '30', null, 'Minutes after an economic event when its alert expires'),
  ('news_link_window_hours', '2', null, 'Attach asset-tagged news published within this many hours before the alert'),
  ('largest_move_weeks_min', '2', null, 'Minimum weeks for stating largest hourly move in N weeks')
on conflict (key, asset_class) do nothing;

create or replace function alert_setting(p_key text, p_class asset_class default null) returns numeric
language sql stable security definer set search_path = public as $$
  select value::numeric from alert_settings
  where key = p_key and (asset_class = p_class or asset_class is null)
  order by asset_class nulls last limit 1
$$;
revoke all on function alert_setting(text, asset_class) from public, anon, authenticated;

-- 2. Economic events calendar -----------------------------------------------
create or replace function local_to_utc(p_date date, p_time time, p_tz text) returns timestamptz
language sql stable as $$
  select (p_date + p_time) at time zone p_tz
$$;

create table if not exists economic_events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  country text not null default 'US',
  impact text not null check (impact in ('low', 'medium', 'high')),
  local_date date not null,
  local_time time not null,
  local_tz text not null default 'America/New_York',
  scheduled_at_utc timestamptz not null,
  source_url text not null,
  affected_classes asset_class[] not null,
  created_at timestamptz not null default now(),
  unique (name, local_date, local_time)
);
alter table economic_events enable row level security;
revoke all on economic_events from anon, authenticated;

create or replace function set_event_utc() returns trigger
language plpgsql as $$
begin
  new.scheduled_at_utc := (new.local_date + new.local_time) at time zone new.local_tz;
  return new;
end $$;

drop trigger if exists economic_events_utc on economic_events;
create trigger economic_events_utc
  before insert or update on economic_events
  for each row execute function set_event_utc();

-- Official schedules for the next 12 months (from 2026-11-25):
--   * Federal Reserve FOMC: https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm (14:00 America/New_York)
--   * BLS CPI: https://www.bls.gov/schedule/news_release/cpi.htm (08:30 America/New_York)
--   * BLS Employment Situation: https://www.bls.gov/schedule/news_release/empsit.htm (08:30 America/New_York)
--   * BEA GDP & PCE: left out because exact 2026-2027 dates could not be confirmed from bea.gov/news/schedule
insert into economic_events (name, country, impact, local_date, local_time, local_tz, scheduled_at_utc, source_url, affected_classes) values
  -- FOMC rate decisions (14:00 ET)
  ('FOMC Rate Decision', 'US', 'high', '2026-12-09', '14:00', 'America/New_York', '2026-12-09 19:00:00+00', 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('FOMC Rate Decision', 'US', 'high', '2027-01-27', '14:00', 'America/New_York', '2027-01-27 19:00:00+00', 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('FOMC Rate Decision', 'US', 'high', '2027-03-17', '14:00', 'America/New_York', '2027-03-17 18:00:00+00', 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('FOMC Rate Decision', 'US', 'high', '2027-04-28', '14:00', 'America/New_York', '2027-04-28 18:00:00+00', 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('FOMC Rate Decision', 'US', 'high', '2027-06-09', '14:00', 'America/New_York', '2027-06-09 18:00:00+00', 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('FOMC Rate Decision', 'US', 'high', '2027-07-28', '14:00', 'America/New_York', '2027-07-28 18:00:00+00', 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('FOMC Rate Decision', 'US', 'high', '2027-09-15', '14:00', 'America/New_York', '2027-09-15 18:00:00+00', 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('FOMC Rate Decision', 'US', 'high', '2027-11-17', '14:00', 'America/New_York', '2027-11-17 19:00:00+00', 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  -- BLS Consumer Price Index (08:30 ET)
  ('US Consumer Price Index (CPI)', 'US', 'high', '2026-12-10', '08:30', 'America/New_York', '2026-12-10 13:30:00+00', 'https://www.bls.gov/schedule/news_release/cpi.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Consumer Price Index (CPI)', 'US', 'high', '2027-01-13', '08:30', 'America/New_York', '2027-01-13 13:30:00+00', 'https://www.bls.gov/schedule/news_release/cpi.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Consumer Price Index (CPI)', 'US', 'high', '2027-02-11', '08:30', 'America/New_York', '2027-02-11 13:30:00+00', 'https://www.bls.gov/schedule/news_release/cpi.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Consumer Price Index (CPI)', 'US', 'high', '2027-03-10', '08:30', 'America/New_York', '2027-03-10 13:30:00+00', 'https://www.bls.gov/schedule/news_release/cpi.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Consumer Price Index (CPI)', 'US', 'high', '2027-04-13', '08:30', 'America/New_York', '2027-04-13 12:30:00+00', 'https://www.bls.gov/schedule/news_release/cpi.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Consumer Price Index (CPI)', 'US', 'high', '2027-05-12', '08:30', 'America/New_York', '2027-05-12 12:30:00+00', 'https://www.bls.gov/schedule/news_release/cpi.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Consumer Price Index (CPI)', 'US', 'high', '2027-06-10', '08:30', 'America/New_York', '2027-06-10 12:30:00+00', 'https://www.bls.gov/schedule/news_release/cpi.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Consumer Price Index (CPI)', 'US', 'high', '2027-07-14', '08:30', 'America/New_York', '2027-07-14 12:30:00+00', 'https://www.bls.gov/schedule/news_release/cpi.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Consumer Price Index (CPI)', 'US', 'high', '2027-08-11', '08:30', 'America/New_York', '2027-08-11 12:30:00+00', 'https://www.bls.gov/schedule/news_release/cpi.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Consumer Price Index (CPI)', 'US', 'high', '2027-09-14', '08:30', 'America/New_York', '2027-09-14 12:30:00+00', 'https://www.bls.gov/schedule/news_release/cpi.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Consumer Price Index (CPI)', 'US', 'high', '2027-10-14', '08:30', 'America/New_York', '2027-10-14 12:30:00+00', 'https://www.bls.gov/schedule/news_release/cpi.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Consumer Price Index (CPI)', 'US', 'high', '2027-11-10', '08:30', 'America/New_York', '2027-11-10 13:30:00+00', 'https://www.bls.gov/schedule/news_release/cpi.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  -- BLS Employment Situation / Jobs Report (08:30 ET)
  ('US Employment Situation (Jobs Report)', 'US', 'high', '2026-12-04', '08:30', 'America/New_York', '2026-12-04 13:30:00+00', 'https://www.bls.gov/schedule/news_release/empsit.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Employment Situation (Jobs Report)', 'US', 'high', '2027-01-08', '08:30', 'America/New_York', '2027-01-08 13:30:00+00', 'https://www.bls.gov/schedule/news_release/empsit.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Employment Situation (Jobs Report)', 'US', 'high', '2027-02-05', '08:30', 'America/New_York', '2027-02-05 13:30:00+00', 'https://www.bls.gov/schedule/news_release/empsit.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Employment Situation (Jobs Report)', 'US', 'high', '2027-03-05', '08:30', 'America/New_York', '2027-03-05 13:30:00+00', 'https://www.bls.gov/schedule/news_release/empsit.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Employment Situation (Jobs Report)', 'US', 'high', '2027-04-02', '08:30', 'America/New_York', '2027-04-02 12:30:00+00', 'https://www.bls.gov/schedule/news_release/empsit.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Employment Situation (Jobs Report)', 'US', 'high', '2027-05-07', '08:30', 'America/New_York', '2027-05-07 12:30:00+00', 'https://www.bls.gov/schedule/news_release/empsit.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Employment Situation (Jobs Report)', 'US', 'high', '2027-06-04', '08:30', 'America/New_York', '2027-06-04 12:30:00+00', 'https://www.bls.gov/schedule/news_release/empsit.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Employment Situation (Jobs Report)', 'US', 'high', '2027-07-02', '08:30', 'America/New_York', '2027-07-02 12:30:00+00', 'https://www.bls.gov/schedule/news_release/empsit.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Employment Situation (Jobs Report)', 'US', 'high', '2027-08-06', '08:30', 'America/New_York', '2027-08-06 12:30:00+00', 'https://www.bls.gov/schedule/news_release/empsit.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Employment Situation (Jobs Report)', 'US', 'high', '2027-09-03', '08:30', 'America/New_York', '2027-09-03 12:30:00+00', 'https://www.bls.gov/schedule/news_release/empsit.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Employment Situation (Jobs Report)', 'US', 'high', '2027-10-08', '08:30', 'America/New_York', '2027-10-08 12:30:00+00', 'https://www.bls.gov/schedule/news_release/empsit.htm', array['forex','stock','index','commodity','crypto']::asset_class[]),
  ('US Employment Situation (Jobs Report)', 'US', 'high', '2027-11-05', '08:30', 'America/New_York', '2027-11-05 12:30:00+00', 'https://www.bls.gov/schedule/news_release/empsit.htm', array['forex','stock','index','commodity','crypto']::asset_class[])
on conflict (name, local_date, local_time) do nothing;

-- 3. market_alerts & notification_log extensions --------------------------
alter table market_alerts
  add column if not exists kind text not null default 'sharp_move' check (kind in ('sharp_move', 'broad_move', 'economic_event', 'feed_health')),
  add column if not exists severity text not null default 'notable' check (severity in ('notable', 'major')),
  add column if not exists event_id uuid references economic_events(id) on delete set null,
  add column if not exists dedupe_key text,
  add column if not exists affected_classes asset_class[],
  add column if not exists expires_at timestamptz,
  add column if not exists is_internal boolean not null default false;

drop index if exists market_alerts_dedupe;
create unique index market_alerts_dedupe on market_alerts (dedupe_key);
create index if not exists market_alerts_active on market_alerts (expires_at, created_at desc) where not is_internal;

drop policy if exists market_alerts_read on market_alerts;
create policy market_alerts_read on market_alerts for select to authenticated using (not is_internal);

alter table notification_log
  add column if not exists status text not null default 'sent' check (status in ('pending', 'sent', 'failed'));

-- Helper: queue pending notification_log rows for eligible users (no push sender here).
create or replace function queue_alert_notifications(p_alert_id uuid, p_classes asset_class[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  insert into notification_log (user_id, kind, ref_id, status)
  select distinct um.user_id, 'market_alert'::notification_kind, p_alert_id, 'pending'
  from user_markets um
  join notification_settings ns on ns.user_id = um.user_id and ns.market_alerts
  where um.asset_class = any(p_classes);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function queue_alert_notifications(uuid, asset_class[]) from public, anon, authenticated;

-- 4. Sharp-move detector (zero provider calls) ------------------------------
create or replace function detect_move_alerts(p_at timestamptz default now()) returns int
language plpgsql security definer set search_path = public as $$
declare
  notable_mult numeric := alert_setting('notable_atr_mult');
  major_mult numeric := alert_setting('major_atr_mult');
  cooldown_h int := alert_setting('cooldown_hours')::int;
  max_per_hour int := alert_setting('max_alerts_per_hour')::int;
  group_n int := alert_setting('group_threshold')::int;
  exp_hours int := alert_setting('move_expiry_hours')::int;
  news_win_h int := alert_setting('news_link_window_hours')::int;
  weeks_min int := alert_setting('largest_move_weeks_min')::int;

  hourly_used int;
  a record;
  bars record;
  tr_sum numeric; atr14 numeric; abs_move numeric; pct numeric; dir text; sev text; min_pct numeric;
  weeks_largest int;
  cand_rows jsonb := '[]'::jsonb;
  grp record;
  item jsonb;
  art_id uuid; art_title text; sig_id uuid;
  hl text; body text; dkey text; aid uuid; made int := 0;
  last_sev text; last_at timestamptz;
begin
  select count(*) into hourly_used
  from market_alerts
  where not is_sample and not is_internal and created_at > p_at - interval '1 hour';
  if hourly_used >= max_per_hour then return 0; end if;

  for a in select * from assets where is_active and not is_stale loop
    continue when not market_open_at(a.asset_class::text, a.kind, p_at);

    -- Fetch last 16 final 1h candles (latest bar + 14 for ATR(14) + prior close).
    with last16 as (
      select open_time, high, low, close,
             lag(close) over (order by open_time) as prev_close
      from candles
      where asset_id = a.id and timeframe = '1h' and is_final and open_time <= p_at
      order by open_time desc
      limit 16
    ),
    ordered as (
      select *, row_number() over (order by open_time desc) as rn from last16
    )
    select
      max(open_time) filter (where rn = 1) as latest_t,
      max(close) filter (where rn = 1) as latest_c,
      max(prev_close) filter (where rn = 1) as prev_c,
      avg(greatest(high - low, abs(high - prev_close), abs(low - prev_close))) filter (where rn between 2 and 15 and prev_close is not null) as atr14,
      count(*) filter (where rn between 2 and 15 and prev_close is not null) as atr_n
    into bars from ordered;

    continue when bars.latest_t is null or bars.prev_c is null or bars.prev_c <= 0 or bars.atr14 is null or bars.atr14 <= 0 or bars.atr_n < 14;
    continue when bars.latest_t < p_at - interval '2 hours';

    abs_move := abs(bars.latest_c - bars.prev_c);
    pct := ((bars.latest_c - bars.prev_c) / bars.prev_c) * 100.0;
    dir := case when bars.latest_c >= bars.prev_c then 'up' else 'down' end;
    min_pct := alert_setting('min_pct_move', a.asset_class);

    continue when abs_move < notable_mult * bars.atr14 or abs(pct) < min_pct;
    sev := case when abs_move >= major_mult * bars.atr14 then 'major' else 'notable' end;

    -- Cooldown: skip if an alert was raised recently unless major overrides notable.
    select severity, created_at into last_sev, last_at
    from market_alerts
    where asset_id = a.id and not is_sample and not is_internal
      and created_at > p_at - make_interval(hours => cooldown_h)
    order by created_at desc limit 1;
    continue when last_at is not null and not (sev = 'major' and last_sev = 'notable');

    -- Dedupe per asset + hour.
    dkey := 'move:' || a.id || ':' || to_char(bars.latest_t at time zone 'UTC', 'YYYYMMDDHH24');
    continue when exists (select 1 from market_alerts where dedupe_key = dkey);

    cand_rows := cand_rows || jsonb_build_object(
      'asset_id', a.id, 'symbol', a.symbol, 'name', a.name, 'asset_class', a.asset_class::text,
      'dir', dir, 'sev', sev, 'pct', round(abs(pct), 1), 'latest_t', bars.latest_t, 'dkey', dkey
    );
  end loop;

  -- Check if >= group_threshold assets in the same class + direction triggered together.
  for grp in
    select elem ->> 'asset_class' as ac, elem ->> 'dir' as dir, count(*) as cnt,
           max(elem ->> 'latest_t') as latest_t,
           bool_or((elem ->> 'sev') = 'major') as any_major
    from jsonb_array_elements(cand_rows) elem
    group by 1, 2
  loop
    if grp.cnt >= group_n then
      exit when hourly_used + made >= max_per_hour;
      dkey := 'broad:' || grp.ac || ':' || grp.dir || ':' || to_char(grp.latest_t::timestamptz at time zone 'UTC', 'YYYYMMDDHH24');
      if not exists (select 1 from market_alerts where dedupe_key = dkey) then
        hl := 'Broad ' || grp.ac || ' ' || case when grp.dir = 'down' then 'sell-off' else 'rally' end || ' in the last hour.';
        body := 'Multiple ' || grp.ac || ' assets moved sharply together. No signal yet: setups are sent only once entry and stop levels pass checks.';
        insert into market_alerts (asset_class, kind, severity, headline, body, dedupe_key, affected_classes, expires_at, is_sample, created_at)
        values (grp.ac::asset_class, 'broad_move', case when grp.any_major then 'major' else 'notable' end, hl, body, dkey,
                array[grp.ac]::asset_class[], p_at + make_interval(hours => exp_hours), false, p_at)
        returning id into aid;
        perform queue_alert_notifications(aid, array[grp.ac]::asset_class[]);
        made := made + 1;
      end if;
    else
      for item in
        select elem from jsonb_array_elements(cand_rows) elem
        where elem ->> 'asset_class' = grp.ac and elem ->> 'dir' = grp.dir
      loop
        exit when hourly_used + made >= max_per_hour;
        -- Compute "largest move in N weeks" only when true for >= weeks_min weeks.
        with hist as (
          select open_time,
                 ((close - lag(close) over (order by open_time)) / nullif(lag(close) over (order by open_time), 0)) * 100.0 as hpct
          from candles
          where asset_id = (item ->> 'asset_id')::uuid and timeframe = '1h' and is_final
            and open_time < (item ->> 'latest_t')::timestamptz
            and open_time >= (item ->> 'latest_t')::timestamptz - interval '12 weeks'
        ),
        newer_bigger as (
          select max(open_time) as last_bigger
          from hist
          where (item ->> 'dir' = 'down' and hpct <= -(item ->> 'pct')::numeric)
             or (item ->> 'dir' = 'up' and hpct >= (item ->> 'pct')::numeric)
        )
        select case
          when last_bigger is null then 12
          else floor(extract(epoch from ((item ->> 'latest_t')::timestamptz - last_bigger)) / (7 * 86400))::int
        end into weeks_largest from newer_bigger;

        -- Linked news article within previous 2 hours.
        select na.id, na.title into art_id, art_title
        from news_articles na
        join news_article_assets naa on naa.article_id = na.id
        where naa.asset_id = (item ->> 'asset_id')::uuid
          and not na.is_sample
          and na.published_at between p_at - make_interval(hours => news_win_h) and p_at
        order by na.published_at desc limit 1;

        -- Linked active signal if one exists.
        select s.id into sig_id
        from signals s
        where s.asset_id = (item ->> 'asset_id')::uuid and not s.is_sample and s.status in ('active', 'tp1_hit', 'tp2_hit')
        order by s.published_at desc limit 1;

        -- Fixed wording templates. Non-crypto NEVER contains numbers or prices.
        if item ->> 'asset_class' = 'crypto' then
          hl := (item ->> 'symbol') || ' ' || case when item ->> 'dir' = 'down' then 'fell ' else 'rose ' end
                || (item ->> 'pct') || '% in one hour'
                || case when coalesce(weeks_largest, 0) >= weeks_min
                        then ', its largest hourly ' || case when item ->> 'dir' = 'down' then 'drop' else 'gain' end || ' in ' || weeks_largest || ' weeks.'
                        else '.' end;
        else
          hl := (item ->> 'symbol') || ' ' || case when item ->> 'dir' = 'down' then 'fell ' else 'rose ' end
                || case when item ->> 'sev' = 'major' then 'very sharply' else 'sharply' end
                || ' in the last hour'
                || case when coalesce(weeks_largest, 0) >= weeks_min then ', a multi-week extreme.' else '.' end;
        end if;

        body := case when art_id is not null then 'Reported around the same time: ' || art_title || '. ' else '' end
                || case when sig_id is not null
                        then 'An active signal is open for this asset.'
                        else 'No signal yet: a setup is sent only once entry and stop levels pass checks.' end;

        insert into market_alerts (asset_id, asset_class, kind, severity, headline, body, change_pct, window_minutes,
                                   article_id, signal_id, dedupe_key, affected_classes, expires_at, is_sample, created_at)
        values ((item ->> 'asset_id')::uuid, (item ->> 'asset_class')::asset_class, 'sharp_move', item ->> 'sev',
                hl, body,
                case when item ->> 'asset_class' = 'crypto' then (case when item ->> 'dir' = 'down' then -(item ->> 'pct')::numeric else (item ->> 'pct')::numeric end) else null end,
                60, art_id, sig_id, item ->> 'dkey', array[item ->> 'asset_class']::asset_class[],
                p_at + make_interval(hours => exp_hours), false, p_at)
        returning id into aid;

        perform queue_alert_notifications(aid, array[item ->> 'asset_class']::asset_class[]);
        made := made + 1;
      end loop;
    end if;
  end loop;

  return made;
end $$;

-- 5. Scheduled economic event detector --------------------------------------
create or replace function detect_event_alerts(p_at timestamptz default now()) returns int
language plpgsql security definer set search_path = public as $$
declare
  lead_m int := alert_setting('event_lead_minutes')::int;
  exp_after_m int := alert_setting('event_expiry_after_minutes')::int;
  ev record;
  dkey text; hl text; body text; aid uuid; made int := 0;
begin
  for ev in
    select * from economic_events
    where impact = 'high'
      and scheduled_at_utc > p_at
      and scheduled_at_utc <= p_at + make_interval(mins => lead_m)
    order by scheduled_at_utc
  loop
    dkey := 'event:' || ev.id;
    continue when exists (select 1 from market_alerts where dedupe_key = dkey);
    hl := ev.name || ' due at ' || to_char(ev.scheduled_at_utc at time zone ev.local_tz, 'HH24:MI') || ' New York.';
    body := 'Scheduled ' || ev.country || ' high-impact release. Volatility may increase around the announcement.';
    insert into market_alerts (asset_class, kind, severity, event_id, headline, body, dedupe_key, affected_classes, expires_at, is_sample, created_at)
    values (ev.affected_classes[1], 'economic_event', 'major', ev.id, hl, body, dkey, ev.affected_classes,
            ev.scheduled_at_utc + make_interval(mins => exp_after_m), false, p_at)
    returning id into aid;
    perform queue_alert_notifications(aid, ev.affected_classes);
    made := made + 1;
  end loop;
  return made;
end $$;

create or replace function run_alert_detector(p_at timestamptz default now()) returns int
language plpgsql security definer set search_path = public as $$
begin
  return detect_move_alerts(p_at) + detect_event_alerts(p_at);
end $$;

revoke all on function local_to_utc(date, time, text), set_event_utc(),
  detect_move_alerts(timestamptz), detect_event_alerts(timestamptz), run_alert_detector(timestamptz)
  from public, anon, authenticated;

select cron.schedule('detect-alerts', '*/5 * * * *', $$select run_alert_detector()$$);
