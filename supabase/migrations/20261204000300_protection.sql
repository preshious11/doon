-- Production readiness: master switch, circuit breaker, operator alerts, daily self-check, status view, weekly review, crash-report intake.
-- Decision recorded: the owner's address and device live in operator_settings (private), not app_flags, because app_flags is readable by every signed-in user.

insert into app_flags (key, value, description) values
  ('publishing_paused', 'false', 'Master switch. Set to true to stop ALL new publishing at once. Open signals keep being tracked. Set back to false to resume.'),
  ('circuit_breaker_tripped', 'false', 'Set to true by the automatic circuit breaker, which also stops all new publishing. It stays true until the owner sets it back to false.')
on conflict (key) do nothing;

insert into vetting_settings (key, asset_class, value)
select k, null, v from (values
  ('breaker_crypto_candle_max_minutes', '150'),
  ('breaker_other_candle_max_minutes', '300'),
  ('breaker_failures_in_row', '6'),
  ('breaker_max_published_per_hour', '8'),
  ('breaker_jump_assets', '5'),
  ('breaker_jump_percent', '20'),
  ('breaker_db_errors', '5'),
  ('db_size_alert_mb', '400'),
  ('gemini_alert_requests', '400'),
  ('push_failure_alert_percent', '30')
) t(k, v) where not exists (select 1 from vetting_settings s where s.key = t.k and s.asset_class is null);

create table if not exists operator_settings (key text primary key, value text not null, updated_at timestamptz not null default now());
alter table operator_settings enable row level security;
revoke all on operator_settings from public, anon, authenticated;

create table if not exists operator_alerts (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null,
  severity text not null default 'warning' check (severity in ('info', 'warning', 'critical')),
  text text not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  channels text,
  sent_at timestamptz
);
create index if not exists operator_alerts_kind_at on operator_alerts (kind, at);
alter table operator_alerts enable row level security;
revoke all on operator_alerts from public, anon, authenticated;

create table if not exists circuit_events (id bigint generated always as identity primary key, at timestamptz not null default now(), reason text not null);
alter table circuit_events enable row level security;
revoke all on circuit_events from public, anon, authenticated;

create table if not exists self_check_results (id bigint generated always as identity primary key, at timestamptz not null default now(), ok boolean not null, details jsonb not null);
alter table self_check_results enable row level security;
revoke all on self_check_results from public, anon, authenticated;

create table if not exists backup_log (id bigint generated always as identity primary key, at timestamptz not null default now(), dump_name text not null, tables int not null, rows_total bigint not null, ok boolean not null);
alter table backup_log enable row level security;
revoke all on backup_log from public, anon, authenticated;

create table if not exists app_errors (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  message text not null, stack text, screen text, platform text, app_version text
);
create index if not exists app_errors_at on app_errors (at);
alter table app_errors enable row level security;
revoke all on app_errors from public, anon, authenticated;

-- App crash and error reports: no account, no person, no money. Only the error text, the screen, the platform and the version, capped in size and rate.
create or replace function report_app_error(p_message text, p_stack text default null, p_screen text default null, p_platform text default null, p_version text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_message is null or length(btrim(p_message)) = 0 then return; end if;
  if (select count(*) from app_errors where at > now() - interval '1 hour') >= 300 then return; end if;
  insert into app_errors (message, stack, screen, platform, app_version)
  values (left(p_message, 500), left(p_stack, 2000), left(p_screen, 100), left(p_platform, 20), left(p_version, 20));
end $$;
revoke all on function report_app_error(text, text, text, text, text) from public;
grant execute on function report_app_error(text, text, text, text, text) to anon, authenticated;

-- One alert per kind per window: the same problem does not alert again until the window has passed.
create or replace function raise_operator_alert(p_kind text, p_text text, p_severity text default 'warning', p_window interval default interval '6 hours') returns bigint
language plpgsql security definer set search_path = public as $$
declare id bigint;
begin
  if exists (select 1 from operator_alerts where kind = p_kind and at > now() - p_window) then return null; end if;
  insert into operator_alerts (kind, severity, text) values (p_kind, p_severity, p_text) returning operator_alerts.id into id;
  return id;
end $$;
revoke all on function raise_operator_alert(text, text, text, interval) from public, anon, authenticated;

create or replace function trip_circuit_breaker(p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update app_flags set value = 'true', updated_at = now() where key = 'circuit_breaker_tripped';
  insert into circuit_events (reason) values (p_reason);
  perform raise_operator_alert('circuit_breaker', 'The circuit breaker stopped all new publishing: ' || p_reason || '. It stays stopped until you turn it back on.', 'critical', interval '1 hour');
end $$;
revoke all on function trip_circuit_breaker(text) from public, anon, authenticated;

-- The five automatic triggers. Returns the reason that tripped it (or null). Does nothing when it is already tripped.
create or replace function circuit_check() returns text
language plpgsql security definer set search_path = public, cron as $$
declare reason text; n int; lim int; r record;
begin
  if coalesce((select value from app_flags where key = 'circuit_breaker_tripped'), 'false') = 'true' then return null; end if;

  -- 1. The newest candle of a market is too old while that market is open.
  for r in select a.asset_class::text as cls, max(a.kind) as kind, max(c.open_time) as newest
           from assets a join candles c on c.asset_id = a.id and c.timeframe = '1h' and c.is_final
           where a.is_active group by a.asset_class loop
    lim := case when r.cls = 'crypto' then coalesce(vet_setting('breaker_crypto_candle_max_minutes', null), 150) else coalesce(vet_setting('breaker_other_candle_max_minutes', null), 300) end;
    if market_open_at(r.cls, r.kind, now()) and now() - r.newest > make_interval(mins => lim::int) then
      reason := 'the newest ' || r.cls || ' candle is more than ' || lim::int || ' minutes old'; exit;
    end if;
  end loop;

  -- 2. The pipeline failed or timed out several times in a row.
  if reason is null then
    lim := coalesce(vet_setting('breaker_failures_in_row', null), 6);
    select count(*) into n from (select timed_out, status_code from pipeline_requests where answered_at is not null order by requested_at desc limit lim::int) x
      where coalesce(timed_out, false) or coalesce(status_code, 0) >= 400 or status_code is null;
    if n >= lim and (select count(*) from pipeline_requests where answered_at is not null) >= lim then reason := 'the pipeline failed or timed out ' || lim::int || ' times in a row'; end if;
  end if;

  -- 3. Too many signals published in the last hour (history: at most 4 an hour).
  if reason is null then
    lim := coalesce(vet_setting('breaker_max_published_per_hour', null), 8);
    select count(*) into n from signals where not is_sample and published_at > now() - interval '1 hour';
    if n > lim then reason := n || ' signals were published in one hour (limit ' || lim::int || ')'; end if;
  end if;

  -- 4. A price jump beyond the bad-tick limit on several assets at once.
  if reason is null then
    lim := coalesce(vet_setting('breaker_jump_assets', null), 5);
    select count(*) into n from (
      select c.asset_id from candles c where c.timeframe = '1h' and c.is_final and c.open_time > now() - interval '3 hours'
        and exists (select 1 from candles p where p.asset_id = c.asset_id and p.timeframe = '1h' and p.is_final and p.open_time = c.open_time - interval '1 hour'
                    and abs(c.close - p.close) / nullif(p.close, 0) * 100 > coalesce(vet_setting('breaker_jump_percent', null), 20))
      group by c.asset_id) j;
    if n >= lim then reason := n || ' assets jumped more than ' || coalesce(vet_setting('breaker_jump_percent', null), 20)::int || ' percent in one candle'; end if;
  end if;

  -- 5. The database reports errors: scheduled jobs failing.
  if reason is null then
    lim := coalesce(vet_setting('breaker_db_errors', null), 5);
    select count(*) into n from cron.job_run_details where status = 'failed' and start_time > now() - interval '15 minutes';
    if n >= lim then reason := n || ' scheduled database jobs failed in 15 minutes'; end if;
  end if;

  if reason is not null then perform trip_circuit_breaker(reason); end if;
  return reason;
end $$;
revoke all on function circuit_check() from public, anon, authenticated;

create or replace function publish_gate(p_id uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c signal_candidates; a assets;
  risk numeric; dev numeric; frac numeric; jump_k numeric; max_age int;
  closes_at timestamptz; first_after timestamptz;
  hi numeric; lo numeric; live numeric; live_at timestamptz; live_ok boolean;
  prev_close numeric; bar_close numeric; next_close numeric; bar_high numeric; bar_low numeric; ordered boolean; d int;
begin
  select * into c from signal_candidates where id = p_id;
  if not found then return 'candidate not found'; end if;
  select * into a from assets where id = c.asset_id;
  if a.id is null then return 'asset not found'; end if;
  if coalesce((select value from app_flags where key = 'publishing_paused'), 'false') = 'true' then return 'publishing is paused by the owner'; end if;
  if coalesce((select value from app_flags where key = 'circuit_breaker_tripped'), 'false') = 'true' then return 'publishing is stopped by the circuit breaker'; end if;
  if c.rule is null or c.vetted_at is null or c.reviewed_by is null then return 'candidate was not vetted'; end if;

  if not vet_setting_bool('rule_enabled:' || c.rule) then return 'publishing is switched off for the ' || c.rule || ' rule'; end if;
  if not vet_setting_bool('timeframe_enabled:' || c.timeframe::text) then return 'publishing is switched off for the ' || c.timeframe || ' timeframe'; end if;

  -- Levels: present, positive, on the right side, in order.
  if c.entry_price is null or c.stop_loss is null or c.tp1 is null or c.tp2 is null or c.tp3 is null
     or least(c.entry_price, c.stop_loss, c.tp1, c.tp2, c.tp3) <= 0 then
    return 'levels are missing or not positive';
  end if;
  ordered := case when c.direction = 'buy'
    then c.stop_loss < c.entry_price and c.entry_price < c.tp1 and c.tp1 < c.tp2 and c.tp2 < c.tp3
    else c.stop_loss > c.entry_price and c.entry_price > c.tp1 and c.tp1 > c.tp2 and c.tp2 > c.tp3 end;
  if not ordered then return 'stop and targets are not in the right order for a ' || c.direction; end if;

  risk := abs(c.entry_price - c.stop_loss);
  if c.atr is null or c.atr <= 0 then return 'no ATR on the candidate'; end if;
  dev := coalesce(vet_setting('max_level_deviation', a.asset_class), 0.05);
  if abs(risk / c.atr - 1.5) / 1.5 > dev
     or abs(abs(c.tp1 - c.entry_price) / risk - 1) > dev
     or abs(abs(c.tp2 - c.entry_price) / risk - 2) > dev
     or abs(abs(c.tp3 - c.entry_price) / risk - 3) > dev then
    return 'levels do not follow the design (1.5 ATR stop, 1R/2R/3R targets); the price is probably too small to store exactly';
  end if;
  if abs(c.tp2 - c.entry_price) / risk < vet_setting('min_reward_to_risk_tp2', a.asset_class) then
    return 'reward to risk at TP2 is below the minimum';
  end if;
  if risk / c.atr < vet_setting('min_stop_atr', a.asset_class) or risk / c.atr > vet_setting('max_stop_atr', a.asset_class) then
    return 'stop distance is outside the allowed range';
  end if;
  d := a.price_decimals;
  if (select count(distinct v) from unnest(array[round(c.entry_price, d), round(c.stop_loss, d), round(c.tp1, d), round(c.tp2, d), round(c.tp3, d)]) v) < 5 then
    return 'levels would show as equal at ' || d || ' decimals';
  end if;

  -- Timing: not too long after the candle closed.
  closes_at := c.candle_open_time + tf_interval(c.timeframe);
  frac := coalesce(vet_setting('max_publish_delay_fraction', a.asset_class), 0.25);
  if now() > closes_at + tf_interval(c.timeframe) * frac then
    return 'too late: the candle closed ' || round(extract(epoch from now() - closes_at) / 60) || ' minutes ago';
  end if;
  if a.is_stale then return 'asset data is stale'; end if;
  if not market_open_at(a.asset_class::text, a.kind, now()) then return 'market is closed'; end if;

  -- Candle quality: a jump is only believed once the next candle has closed near it (quotes and candles come from the same provider, so a quote is not a second source).
  jump_k := coalesce(vet_setting('max_candle_jump_atr', a.asset_class), 4);
  select high, low, close into bar_high, bar_low, bar_close from candles
    where asset_id = c.asset_id and timeframe = c.timeframe and open_time = c.candle_open_time and is_final;
  if bar_close is null then return 'the signal candle is not stored as final'; end if;
  select close into prev_close from candles
    where asset_id = c.asset_id and timeframe = c.timeframe and open_time < c.candle_open_time and is_final order by open_time desc limit 1;

  select lp.price, lp.fetched_at into live, live_at from latest_prices lp where lp.asset_id = c.asset_id and not lp.is_sample and lp.price > 0;
  live_ok := live is not null and live_at >= now() - make_interval(mins => coalesce(vet_setting('live_quote_max_age_minutes', a.asset_class), 15)::int);

  if bar_high - bar_low > jump_k * c.atr or (prev_close is not null and abs(bar_close - prev_close) > jump_k * c.atr) then
    select close into next_close from candles
      where asset_id = c.asset_id and timeframe = c.timeframe and open_time = closes_at and is_final;
    if next_close is null or abs(next_close - bar_close) > c.atr then
      return 'the candle jumped more than ' || jump_k || ' ATR and the next candle has not confirmed it';
    end if;
  end if;
  if not live_ok and a.asset_class <> 'crypto' then
    return 'no recent price to check this signal against';
  end if;

  -- Price since the candle closed: already at the stop or at target 1?
  select max(high), min(low) into hi, lo from candles
    where asset_id = c.asset_id and timeframe = c.timeframe and is_final and open_time >= closes_at;
  if live_ok then hi := greatest(coalesce(hi, live), live); lo := least(coalesce(lo, live), live); end if;
  if hi is not null then
    if c.direction = 'buy' and lo <= c.stop_loss then return 'price has already reached the stop'; end if;
    if c.direction = 'buy' and hi >= c.tp1 then return 'price has already reached target 1'; end if;
    if c.direction = 'sell' and hi >= c.stop_loss then return 'price has already reached the stop'; end if;
    if c.direction = 'sell' and lo <= c.tp1 then return 'price has already reached target 1'; end if;
  end if;
  if live_ok and abs(live - c.entry_price) > vet_setting('max_price_drift_atr', a.asset_class) * c.atr then
    return 'the current price is more than ' || vet_setting('max_price_drift_atr', a.asset_class) || ' ATR away from the entry';
  end if;
  return null;
end $$;
revoke all on function publish_gate(uuid) from public, anon, authenticated;
grant execute on function publish_gate(uuid) to service_role;

-- A level problem on an open signal, or null. Used by the daily self-check.
create or replace function signal_levels_problem(s signals) returns text language sql immutable as $$
  select case
    when s.entry_price is null or s.stop_loss is null or s.tp1 is null or least(s.entry_price, s.stop_loss, s.tp1) <= 0 then 'missing or not positive levels'
    when s.direction = 'buy' and not (s.stop_loss < s.entry_price and s.entry_price < s.tp1 and (s.tp2 is null or s.tp1 < s.tp2) and (s.tp3 is null or coalesce(s.tp2, s.tp1) < s.tp3)) then 'levels in the wrong order for a buy'
    when s.direction = 'sell' and not (s.stop_loss > s.entry_price and s.entry_price > s.tp1 and (s.tp2 is null or s.tp1 > s.tp2) and (s.tp3 is null or coalesce(s.tp2, s.tp1) > s.tp3)) then 'levels in the wrong order for a sell'
    else null end
$$;
revoke all on function signal_levels_problem(signals) from public, anon, authenticated;

-- Daily self-check: open signals, stats against raw signals, duplicates and conflicts, the audit table. Writes a result row and alerts on any failure.
create or replace function daily_self_check() returns boolean
language plpgsql security definer set search_path = public as $$
declare problems jsonb := '[]'::jsonb; n int; s signals; ok boolean; raw_n int; raw_net numeric; v_n int; v_net numeric; a_n int;
begin
  for s in select * from signals sg where sg.status in ('active', 'tp1_hit', 'tp2_hit') and not sg.is_sample loop
    if signal_levels_problem(s) is not null then problems := problems || jsonb_build_object('check', 'levels', 'signal', s.id, 'problem', signal_levels_problem(s)); end if;
    if s.expires_at is not null and now() > s.expires_at + interval '10 minutes' then problems := problems || jsonb_build_object('check', 'stale', 'signal', s.id, 'problem', 'open past its expiry'); end if;
  end loop;
  select count(*) into n from (select asset_id from signals where status in ('active', 'tp1_hit', 'tp2_hit') and not is_sample group by asset_id having count(*) > 1) d;
  if n > 0 then problems := problems || jsonb_build_object('check', 'duplicates', 'problem', n || ' assets have more than one open signal'); end if;
  select count(*) into n from (select candidate_id from signals where candidate_id is not null and not is_sample group by candidate_id having count(*) > 1) d;
  if n > 0 then problems := problems || jsonb_build_object('check', 'duplicates', 'problem', n || ' candidates were published more than once'); end if;
  select count(*) into n from signals x join signals y on y.asset_id = x.asset_id and y.id <> x.id and y.direction <> x.direction
    and y.status in ('active', 'tp1_hit', 'tp2_hit') where x.status in ('active', 'tp1_hit', 'tp2_hit') and not x.is_sample and not y.is_sample;
  if n > 0 then problems := problems || jsonb_build_object('check', 'conflicts', 'problem', 'open signals in opposite directions on one asset'); end if;
  -- the platform-wide statistics against the raw signals
  select closed_count, net_r into v_n, v_net from signal_stats_global where period = 'all' and asset_class = 'all' and symbol = 'all';
  select count(*), coalesce(sum(coalesce(result_r, 0)), 0) into raw_n, raw_net from signals
    where not is_sample and provenance = 'pipeline' and status in ('tp3_hit', 'stopped', 'expired') and closed_at is not null;
  if coalesce(v_n, 0) <> raw_n or abs(coalesce(v_net, 0) - raw_net) > 0.02 then problems := problems || jsonb_build_object('check', 'stats', 'problem', 'the statistics do not match the raw signals (' || coalesce(v_n, 0) || ' against ' || raw_n || ')'); end if;
  -- the audit table: every row has a reason and a name
  select count(*) into a_n from signal_audit where length(btrim(coalesce(reason, ''))) = 0 or length(btrim(coalesce(changed_by, ''))) = 0;
  if a_n > 0 then problems := problems || jsonb_build_object('check', 'audit', 'problem', a_n || ' audit rows without a reason or a name'); end if;
  ok := jsonb_array_length(problems) = 0;
  insert into self_check_results (ok, details) values (ok, jsonb_build_object('problems', problems, 'open_signals_checked', (select count(*) from signals where status in ('active', 'tp1_hit', 'tp2_hit') and not is_sample)));
  if not ok then perform raise_operator_alert('self_check', 'The daily self-check found ' || jsonb_array_length(problems) || ' problem(s). Read the latest row of self_check_results.', 'critical', interval '12 hours'); end if;
  return ok;
end $$;
revoke all on function daily_self_check() from public, anon, authenticated;

-- Other alerts the owner should get.
create or replace function operator_checks() returns integer
language plpgsql security definer set search_path = public as $$
declare n int; m int; raised int := 0; id bigint;
begin
  perform circuit_check();
  -- the pipeline has not answered successfully for 20 minutes (only once it has been recording)
  if exists (select 1 from pipeline_requests) and not exists (select 1 from pipeline_requests where answered_at > now() - interval '20 minutes' and coalesce(status_code, 0) = 200) then
    id := raise_operator_alert('pipeline_stalled', 'The pipeline has not answered successfully for 20 minutes.', 'critical', interval '1 hour'); if id is not null then raised := raised + 1; end if;
  end if;
  select count(*) filter (where status in ('failed', 'gave_up')), count(*) filter (where status in ('delivered', 'failed', 'gave_up')) into n, m from push_deliveries where created_at > now() - interval '24 hours';
  if m >= 10 and 100.0 * n / m > coalesce(vet_setting('push_failure_alert_percent', null), 30) then
    id := raise_operator_alert('push_failures', 'More than ' || coalesce(vet_setting('push_failure_alert_percent', null), 30)::int || ' percent of pushes failed in the last day.', 'warning', interval '12 hours'); if id is not null then raised := raised + 1; end if;
  end if;
  select count(*) into n from ai_requests where at > (date_trunc('day', now() at time zone 'UTC') at time zone 'UTC');
  if n >= coalesce(vet_setting('gemini_alert_requests', null), 400) or exists (select 1 from ai_requests where rate_limited and at > now() - interval '1 hour') then
    id := raise_operator_alert('gemini_quota', 'The text provider is near or at its daily limit (' || n || ' requests today). Signals still publish with measured facts.', 'warning', interval '12 hours'); if id is not null then raised := raised + 1; end if;
  end if;
  if pg_database_size(current_database()) > coalesce(vet_setting('db_size_alert_mb', null), 400) * 1024 * 1024 then
    id := raise_operator_alert('database_size', 'The database is close to the size limit of the plan.', 'warning', interval '24 hours'); if id is not null then raised := raised + 1; end if;
  end if;
  return raised;
end $$;
revoke all on function operator_checks() from public, anon, authenticated;

-- Sends pending alerts: a push to the owner's phone (operator_settings push_token) and an email (operator_settings email, with a Resend key in the vault).
create or replace function dispatch_operator_alerts() returns integer
language plpgsql security definer set search_path = public, extensions, net as $$
declare a record; tok text; mail text; rkey text; chans text; n int := 0;
begin
  select value into tok from operator_settings where key = 'push_token';
  select value into mail from operator_settings where key = 'email';
  begin rkey := public.get_secret('resend_api_key'); exception when others then rkey := null; end;
  for a in select * from operator_alerts where status = 'pending' order by at limit 20 loop
    chans := '';
    if tok is not null then
      perform net.http_post(url := 'https://exp.host/--/api/v2/push/send', headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,
        body := jsonb_build_object('to', tok, 'sound', 'default', 'title', 'Doon operator: ' || a.kind, 'body', a.text), timeout_milliseconds := 10000);
      chans := chans || 'push ';
    end if;
    if mail is not null and rkey is not null then
      perform net.http_post(url := 'https://api.resend.com/emails', headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || rkey),
        body := jsonb_build_object('from', 'Doon alerts <onboarding@resend.dev>', 'to', jsonb_build_array(mail), 'subject', 'Doon operator: ' || a.kind, 'text', a.text), timeout_milliseconds := 10000);
      chans := chans || 'email';
    end if;
    if chans <> '' then update operator_alerts set status = 'sent', channels = btrim(chans), sent_at = now() where id = a.id; n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function dispatch_operator_alerts() from public, anon, authenticated;

-- Weekly: any rule or timeframe whose strict record since the quality checks is negative over at least 30 closed signals gets a recommendation to pause. Nothing is paused automatically.
create or replace view weekly_summary as
with gates as (select coalesce((select value::timestamptz from vetting_settings where key = 'gates_live_at' and asset_class is null limit 1), '-infinity'::timestamptz) as at),
t as (
  select s.id, s.rule, s.timeframe::text as timeframe, s.closed_at, ((s.highest_tp >= 1) or s.status = 'tp3_hit') as first_target, coalesce(s.result_r, 0) as rule_r,
    case when s.status = 'stopped' then -1::numeric
         when s.status = 'tp3_hit' then round(abs(coalesce(s.tp3, s.tp2, s.tp1) - s.entry_price) / nullif(abs(s.entry_price - s.stop_loss), 0), 4)
         when s.status = 'expired' then (select round((case when s.direction = 'buy' then e.price - s.entry_price else s.entry_price - e.price end) / nullif(abs(s.entry_price - s.stop_loss), 0), 4)
                                         from signal_events e where e.signal_id = s.id and e.kind = 'expired' and e.price is not null order by e.occurred_at desc limit 1) end as final_r
  from signals s, gates g
  where not s.is_sample and s.provenance = 'pipeline' and s.entry_reached_at is not null and s.status in ('tp3_hit', 'stopped', 'expired') and s.closed_at is not null and s.published_at >= g.at
), groups as (
  select 'all'::text as dimension, 'all'::text as key, * from t
  union all select 'rule', coalesce(rule, 'unknown'), * from t
  union all select 'timeframe', timeframe, * from t
)
select dimension, key,
  count(*) as closed_signals,
  count(*) filter (where closed_at > now() - interval '7 days') as closed_last_7_days,
  round(sum(final_r), 2) as strict_net_r,
  round(sum(final_r) filter (where closed_at > now() - interval '7 days'), 2) as strict_net_r_last_7_days,
  round(sum(final_r) filter (where final_r > 0) / nullif(abs(sum(final_r) filter (where final_r < 0)), 0), 2) as profit_factor,
  (count(*) >= 30 and sum(final_r) < 0) as recommend_pause
from groups group by dimension, key order by dimension, key;
revoke all on weekly_summary from public, anon, authenticated;

create or replace function weekly_review() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; id bigint;
begin
  for r in select * from weekly_summary where recommend_pause and dimension <> 'all' loop
    id := raise_operator_alert('pause_recommended_' || r.dimension || '_' || r.key,
      'Strict record negative over ' || r.closed_signals || ' closed signals for ' || r.dimension || ' ' || r.key || ' (' || r.strict_net_r || 'R). Consider pausing it. Nothing was paused.', 'warning', interval '6 days');
    if id is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function weekly_review() from public, anon, authenticated;

-- The status view for the owner (not for users).
create or replace view operator_status as
select
  (select jsonb_object_agg(cls, newest) from (select a.asset_class::text as cls, max(c.open_time) as newest from assets a join candles c on c.asset_id = a.id and c.timeframe = '1h' and c.is_final where a.is_active group by 1) x) as last_candle_by_market,
  (select max(requested_at) from pipeline_requests) as last_pipeline_call,
  (select max(answered_at) from pipeline_requests where coalesce(status_code, 0) = 200) as last_pipeline_success,
  (select count(*) from pipeline_requests where timed_out and requested_at > date_trunc('day', now())) as timeouts_today,
  (select count(*) from pipeline_requests where requested_at > date_trunc('day', now())) as pipeline_calls_today,
  (select count(*) from signals where not is_sample and published_at > date_trunc('day', now())) as signals_today,
  (select count(*) from signal_candidates where ai_status = 'pending' and published_signal_id is not null) as text_queue,
  (select round(100.0 * count(*) filter (where status = 'delivered') / nullif(count(*) filter (where status in ('delivered', 'failed', 'gave_up')), 0), 1) from push_deliveries where created_at > now() - interval '24 hours') as push_delivery_percent_24h,
  (select count(*) from ai_requests where at > date_trunc('day', now())) as gemini_requests_today,
  (select max(at) from backup_log where ok) as last_backup,
  coalesce((select value from app_flags where key = 'circuit_breaker_tripped'), 'false') as circuit_breaker_tripped,
  (select reason from circuit_events order by at desc limit 1) as last_breaker_reason,
  coalesce((select value from app_flags where key = 'publishing_paused'), 'false') as publishing_paused,
  (select count(*) from operator_alerts where status = 'pending') as alerts_waiting,
  (select max(at) from self_check_results) as last_self_check,
  (select ok from self_check_results order by at desc limit 1) as last_self_check_ok,
  pg_size_pretty(pg_database_size(current_database())) as database_size;
revoke all on operator_status from public, anon, authenticated;

select cron.schedule('operator-checks', '*/5 * * * *', $$select operator_checks()$$);
select cron.schedule('dispatch-operator-alerts', '* * * * *', $$select dispatch_operator_alerts()$$);
select cron.schedule('daily-self-check', '0 6 * * *', $$select daily_self_check()$$);
select cron.schedule('weekly-review', '0 7 * * 1', $$select weekly_review()$$);
