-- Forex and spot gold have no volume in the data feed, so the "1.5x average volume" confirmation could never pass for them.
-- Where there is no volume, a breakout must instead show momentum: the breakout bar's range is at least 1.2 x ATR(14).
-- Markets with volume keep the volume rule unchanged. The trend and strong-close rules apply everywhere.
create or replace function passes_confirmation(p_rule text, p_side direction, h numeric[], l numeric[], c numeric[], v numeric[]) returns boolean
language plpgsql immutable as $$
declare n int := coalesce(array_length(c, 1), 0); e200 numeric[]; e50 numeric[]; avgv numeric; pos numeric; a numeric;
begin
  if n < 205 then return false; end if;
  e200 := ema_series(c, 200);
  e50 := ema_series(c, 50);
  if p_side = 'buy' and not (c[n] > e200[n] and e50[n] > e50[n - 10]) then return false; end if;
  if p_side = 'sell' and not (c[n] < e200[n] and e50[n] < e50[n - 10]) then return false; end if;
  if p_rule = 'breakout' then
    select avg(x) into avgv from unnest(v[n - 20:n - 1]) x;
    if avgv is not null and avgv > 0 then
      if v[n] is null or v[n] < 1.5 * avgv then return false; end if;
    else
      a := atr_last(h, l, c, 14);
      if a is null or a <= 0 or (h[n] - l[n]) < 1.2 * a then return false; end if;
    end if;
    pos := (c[n] - l[n]) / nullif(h[n] - l[n], 0);
    if pos is null then return false; end if;
    if p_side = 'buy' and pos < 0.7 then return false; end if;
    if p_side = 'sell' and pos > 0.3 then return false; end if;
  end if;
  return true;
end $$;
revoke all on function passes_confirmation(text, direction, numeric[], numeric[], numeric[], numeric[]) from public, anon, authenticated;
