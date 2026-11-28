-- Forex and spot gold do not trade from Friday 17:00 to Sunday 17:00 New York time, but the data feed delivered candles for
-- those hours (a full Saturday of tiny moves). They blur the moving averages that the trend gate uses.
--   1. The candle writer now ignores 15m, 1h and 4h candles that open while the market is closed.
--   2. Candles already stored for those hours are removed, and the derived 4h series is rebuilt.

do $$
declare def text;
begin
  select pg_get_functiondef('public.upsert_candles(uuid, timeframe, text, jsonb)'::regprocedure) into def;
  if def not like '%market closed%' then
    def := regexp_replace(def, 'where h >= l and h >= greatest\(o, c\) and l <= least\(o, c\)',
      'where h >= l and h >= greatest(o, c) and l <= least(o, c)
      -- market closed: forex and spot gold candles that open outside trading hours are ignored
      and (p_tf = ''1d'' or not (a.asset_class = ''forex'' or (a.asset_class = ''commodity'' and a.kind = ''spot''))
           or market_open_at(a.asset_class::text, a.kind::text, t))', 'i');
    execute def;
  end if;
end $$;

delete from candles c using assets a
where a.id = c.asset_id and c.timeframe in ('15m', '1h', '4h')
  and (a.asset_class = 'forex' or (a.asset_class = 'commodity' and a.kind = 'spot'))
  and not market_open_at(a.asset_class::text, a.kind::text, c.open_time);

-- A derived 4h candle needs all four hours; drop any that lost one, then rebuild the series.
delete from candles c
where c.timeframe = '4h' and c.source = 'derived' and c.open_time + interval '4 hours' <= now()
  and (select count(*) from candles h where h.asset_id = c.asset_id and h.timeframe = '1h'
         and h.open_time >= c.open_time and h.open_time < c.open_time + interval '4 hours') < 4;

select build_derived_4h(asset_id) from (select distinct asset_id from candles where timeframe = '4h' and source = 'derived') x;
