-- Brings a database rebuilt from the migrations in line with production for one function and one scheduled job.
-- Production already has both, so running this there changes nothing.

-- collect_candidates exactly as it runs in production today. Production's copy does not include the 'gate' provider, although
-- migration 20261127001000 meant to add it, so assets quoted by 'gate' get candles but no rule signals. Changing that is a decision for the owner.
CREATE OR REPLACE FUNCTION public.collect_candidates()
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
  for a in select id, price_decimals from assets where is_active and not is_stale and quote_provider in ('binance', 'twelvedata') loop
    foreach tf in array array['1h', '4h', '1d']::timeframe[] loop
      select max(open_time) into newest from candles where asset_id = a.id and timeframe = tf and is_final;
      continue when newest is null or exists (select 1 from rule_runs r where r.asset_id = a.id and r.timeframe = tf and r.candle_open_time = newest);
      select array_agg(x.open_time order by x.open_time), array_agg(x.high order by x.open_time), array_agg(x.low order by x.open_time),
             array_agg(x.close order by x.open_time), array_agg(x.volume order by x.open_time)
      into opens, h, l, c, v
      from (select open_time, high, low, close, volume from candles where asset_id = a.id and timeframe = tf and is_final order by open_time desc limit 250) x;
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
end $function$;

-- Nightly trim of old candles.
select cron.schedule('trim-old-candles','15 3 * * *',$job$SELECT public.trim_old_candles()$job$);
