-- Fix pass A7: forex daily bars that the provider supplies for Saturday and Sunday have no hourly trading behind them. They are left out of the rules' inputs, for NEW candidates only
-- (nothing already published or stored changes). A bar belongs to the UTC day of its open time plus one hour, so a bar opening at 23:00 UTC counts for the next day.
create or replace function is_weekend_forex_bar(p_class asset_class, p_tf timeframe, p_open timestamptz) returns boolean
language sql immutable as $$
  select p_class = 'forex' and p_tf = '1d' and extract(dow from (p_open + interval '1 hour') at time zone 'UTC') in (0, 6)
$$;
revoke all on function is_weekend_forex_bar(asset_class, timeframe, timestamptz) from public, anon, authenticated;

create or replace function public.collect_candidates()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a record; tf timeframe; newest timestamptz; opens timestamptz[];
  h numeric[]; l numeric[]; c numeric[]; v numeric[]; found rule_signal; rule_name text; made int := 0; src uuid; dp int;
begin
  select id into src from sources where name = 'Doon rules' limit 1;
  for a in select id, price_decimals, asset_class from assets where is_active and not is_stale and quote_provider in ('binance', 'twelvedata', 'gate') loop
    foreach tf in array array['1h', '4h', '1d']::timeframe[] loop
      select max(open_time) into newest from candles where asset_id = a.id and timeframe = tf and is_final and not is_weekend_forex_bar(a.asset_class, tf, open_time);
      continue when newest is null or exists (select 1 from rule_runs r where r.asset_id = a.id and r.timeframe = tf and r.candle_open_time = newest);
      select array_agg(x.open_time order by x.open_time), array_agg(x.high order by x.open_time), array_agg(x.low order by x.open_time),
             array_agg(x.close order by x.open_time), array_agg(x.volume order by x.open_time)
      into opens, h, l, c, v
      from (select open_time, high, low, close, volume from candles where asset_id = a.id and timeframe = tf and is_final and not is_weekend_forex_bar(a.asset_class, tf, open_time) order by open_time desc limit 250) x;
      dp := a.price_decimals + 2;
      foreach rule_name in array array['ema_cross', 'breakout'] loop
        found := case rule_name when 'ema_cross' then rule_ema_cross(h, l, c, timeframe_label(tf)) else rule_breakout(h, l, c, timeframe_label(tf)) end;
        continue when found.direction is null;
        continue when not passes_confirmation(rule_name, found.direction, h, l, c, v);
        insert into signal_candidates (source_id, asset_id, direction, entry_price, stop_loss, tp1, tp2, tp3, timeframe, source_ref, rule,
                                       candle_open_time, atr, rationale, rationale_beginner, ai_status)
        values (src, a.id, found.direction, round(found.entry, dp), round(found.stop, dp), round(found.tp1, dp), round(found.tp2, dp), round(found.tp3, dp),
                tf, rule_name || ' ' || newest, rule_name, newest, found.atr, found.rationale, found.rationale_beginner, 'pending')
        on conflict do nothing;
        made := made + 1;
      end loop;
      insert into rule_runs (asset_id, timeframe, candle_open_time) values (a.id, tf, newest) on conflict do nothing;
    end loop;
  end loop;
  delete from rule_runs where ran_at < now() - interval '7 days';
  return made;
end $function$
;
