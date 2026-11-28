-- Rule signals for assets quoted by Gate (KAS, PRIME, SATS). Migration 20261127001000 added the 'gate' provider to
-- collect_candidates(), but production's copy lost it later, so these assets get candles and no new candidates.
-- This adds it back to whatever the function currently says, and fails loudly if the text is not what it expects.
do $$
declare def text;
begin
  select pg_get_functiondef('public.collect_candidates()'::regprocedure) into def;
  if def like '%''gate''%' then
    return;
  end if;
  if def not like '%quote_provider in (''binance'', ''twelvedata'')%' then
    raise exception 'collect_candidates() does not have the expected provider list; nothing was changed';
  end if;
  def := replace(def, 'quote_provider in (''binance'', ''twelvedata'')', 'quote_provider in (''binance'', ''twelvedata'', ''gate'')');
  execute def;
end $$;
