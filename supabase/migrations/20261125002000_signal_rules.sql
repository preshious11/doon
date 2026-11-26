-- Signal rules and the collector (Part B, step 1). Two transparent rules, no machine learning. Every rule looks only at
-- final candles. The calculations are plain functions so they can be tested with made-up candles.

create function ema_series(vals numeric[], n int) returns numeric[]
language plpgsql immutable as $$
declare
  out numeric[] := array_fill(null::numeric, array[coalesce(array_length(vals, 1), 0)]);
  k numeric := 2.0 / (n + 1);
  i int;
begin
  if coalesce(array_length(vals, 1), 0) < n then return out; end if;
  out[n] := (select avg(v) from unnest(vals[1:n]) v);
  for i in n + 1 .. array_length(vals, 1) loop
    out[i] := vals[i] * k + out[i - 1] * (1 - k);
  end loop;
  return out;
end $$;

-- Wilder's average true range over the last n bars.
create function atr_last(h numeric[], l numeric[], c numeric[], n int default 14) returns numeric
language plpgsql immutable as $$
declare
  len int := coalesce(array_length(c, 1), 0);
  tr numeric;
  result numeric;
  i int;
begin
  if len < n + 1 then return null; end if;
  result := 0;
  for i in 2 .. n + 1 loop
    result := result + greatest(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1]));
  end loop;
  result := result / n;
  for i in n + 2 .. len loop
    tr := greatest(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1]));
    result := (result * (n - 1) + tr) / n;
  end loop;
  return result;
end $$;

create type rule_signal as (
  direction direction, entry numeric, stop numeric, tp1 numeric, tp2 numeric, tp3 numeric,
  atr numeric, rationale text, rationale_beginner text
);

-- Stop at 1.5 ATR from entry; targets at 1, 2 and 3 times that risk.
create function build_levels(side direction, entry numeric, atr numeric) returns rule_signal
language plpgsql immutable as $$
declare r numeric := atr * 1.5; s int := case side when 'buy' then 1 else -1 end; res rule_signal;
begin
  res.direction := side; res.entry := entry; res.atr := atr;
  res.stop := entry - s * r; res.tp1 := entry + s * r; res.tp2 := entry + s * 2 * r; res.tp3 := entry + s * 3 * r;
  return res;
end $$;

-- Rule 1: EMA 20 crosses EMA 50 on the last final candle, in the direction of the slower average's slope.
create function rule_ema_cross(h numeric[], l numeric[], c numeric[], tf_label text) returns rule_signal
language plpgsql immutable as $$
declare
  n int := coalesce(array_length(c, 1), 0);
  e20 numeric[]; e50 numeric[]; a numeric; res rule_signal;
begin
  if n < 70 then return null; end if;
  e20 := ema_series(c, 20); e50 := ema_series(c, 50); a := atr_last(h, l, c, 14);
  if a is null or a <= 0 then return null; end if;
  if e20[n - 1] <= e50[n - 1] and e20[n] > e50[n] and c[n] > e50[n] and e50[n] > e50[n - 10] then
    res := build_levels('buy', c[n], a);
    res.rationale := 'EMA 20 crossed above EMA 50 on the ' || tf_label || ' chart, with price above a rising EMA 50. Stop loss is 1.5 x ATR(14) below entry; targets are 1, 2 and 3 times that risk.';
    res.rationale_beginner := 'A short-term average of price has just moved above a longer-term one while price is rising. That often marks the start of an upward move. The stop loss sits below entry so a wrong call stays small.';
    return res;
  elsif e20[n - 1] >= e50[n - 1] and e20[n] < e50[n] and c[n] < e50[n] and e50[n] < e50[n - 10] then
    res := build_levels('sell', c[n], a);
    res.rationale := 'EMA 20 crossed below EMA 50 on the ' || tf_label || ' chart, with price below a falling EMA 50. Stop loss is 1.5 x ATR(14) above entry; targets are 1, 2 and 3 times that risk.';
    res.rationale_beginner := 'A short-term average of price has just moved below a longer-term one while price is falling. That often marks the start of a downward move. The stop loss sits above entry so a wrong call stays small.';
    return res;
  end if;
  return null;
end $$;

-- Rule 2: the last final candle closes beyond the previous 20 candles' high or low, and was not an extreme bar.
create function rule_breakout(h numeric[], l numeric[], c numeric[], tf_label text) returns rule_signal
language plpgsql immutable as $$
declare
  n int := coalesce(array_length(c, 1), 0);
  hh numeric; ll numeric; a numeric; res rule_signal;
begin
  if n < 25 then return null; end if;
  a := atr_last(h, l, c, 14);
  if a is null or a <= 0 then return null; end if;
  select max(v) into hh from unnest(h[n - 20:n - 1]) v;
  select min(v) into ll from unnest(l[n - 20:n - 1]) v;
  if (h[n] - l[n]) > 3 * a then return null; end if;
  if c[n] > hh and c[n - 1] <= hh then
    res := build_levels('buy', c[n], a);
    res.rationale := 'Price closed above the 20-candle high on the ' || tf_label || ' chart. Stop loss is 1.5 x ATR(14) below entry; targets are 1, 2 and 3 times that risk.';
    res.rationale_beginner := 'Price has pushed above the highest point of the last 20 candles. Traders watch for this because it can mean buyers are taking over. The stop loss sits below entry.';
    return res;
  elsif c[n] < ll and c[n - 1] >= ll then
    res := build_levels('sell', c[n], a);
    res.rationale := 'Price closed below the 20-candle low on the ' || tf_label || ' chart. Stop loss is 1.5 x ATR(14) above entry; targets are 1, 2 and 3 times that risk.';
    res.rationale_beginner := 'Price has dropped below the lowest point of the last 20 candles. Traders watch for this because it can mean sellers are taking over. The stop loss sits above entry.';
    return res;
  end if;
  return null;
end $$;

create function timeframe_label(tf timeframe) returns text language sql immutable as $$
  select case tf when '15m' then '15-minute' when '1h' then '1-hour' when '4h' then '4-hour' else 'daily' end
$$;

-- Collector: for each active, non-stale asset and timeframe, evaluate the rules once per new final candle.
create function collect_candidates() returns int
language plpgsql security definer set search_path = public as $$
declare
  a record; tf timeframe; newest timestamptz; opens timestamptz[];
  h numeric[]; l numeric[]; c numeric[]; found rule_signal; rule_name text; made int := 0; src uuid; dp int;
begin
  select id into src from sources where name = 'Doon rules' limit 1;
  for a in select id, price_decimals from assets where is_active and not is_stale and quote_provider in ('binance', 'twelvedata') loop
    foreach tf in array array['1h', '4h', '1d']::timeframe[] loop
      select max(open_time) into newest from candles where asset_id = a.id and timeframe = tf and is_final;
      continue when newest is null or exists (select 1 from rule_runs r where r.asset_id = a.id and r.timeframe = tf and r.candle_open_time = newest);
      select array_agg(x.open_time order by x.open_time), array_agg(x.high order by x.open_time), array_agg(x.low order by x.open_time), array_agg(x.close order by x.open_time)
      into opens, h, l, c
      from (select open_time, high, low, close from candles where asset_id = a.id and timeframe = tf and is_final order by open_time desc limit 250) x;
      dp := a.price_decimals + 2;
      foreach rule_name in array array['ema_cross', 'breakout'] loop
        found := case rule_name when 'ema_cross' then rule_ema_cross(h, l, c, timeframe_label(tf)) else rule_breakout(h, l, c, timeframe_label(tf)) end;
        continue when found.direction is null;
        insert into signal_candidates (source_id, asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, source_ref, rule,
                                       candle_open_time, atr, rationale, rationale_beginner)
        values (src, a.id, found.direction, round(found.entry, dp), round(found.stop, dp), round(found.tp1, dp), round(found.tp2, dp), round(found.tp3, dp),
                tf, rule_name || ' ' || newest, rule_name, newest, found.atr, found.rationale, found.rationale_beginner)
        on conflict do nothing;
        made := made + 1;
      end loop;
      insert into rule_runs (asset_id, timeframe, candle_open_time) values (a.id, tf, newest) on conflict do nothing;
    end loop;
  end loop;
  delete from rule_runs where ran_at < now() - interval '7 days';
  return made;
end $$;
revoke all on function collect_candidates() from public, anon, authenticated;
select cron.schedule('collect-candidates', '*/5 * * * *', $$select collect_candidates()$$);
