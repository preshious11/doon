-- test: multi-provider TTL caching, provider_alerts warnings, and external candidate vetting
do $$
declare
  c_id uuid; f_id uuid; g_id uuid; cand uuid;
begin
  select id into c_id from assets where symbol = 'DOGE/USDT';
  select id into f_id from assets where symbol = 'EUR/USD';
  select id into g_id from assets where symbol = 'XAU/USD';

  -- 1. TTL rules: 5m crypto, 15m forex/stock, 60m commodity
  assert asset_cache_ttl('crypto') = 5, 'crypto TTL must be 5m';
  assert asset_cache_ttl('forex') = 15, 'forex TTL must be 15m';
  assert asset_cache_ttl('stock') = 15, 'stock TTL must be 15m';
  assert asset_cache_ttl('commodity') = 60, 'commodity TTL must be 60m';

  -- Freshly updated price skips refresh; stale price needs refresh
  insert into latest_prices (asset_id, price, fetched_at, is_sample)
  values (c_id, 0.25, now() - interval '2 minutes', false)
  on conflict (asset_id) do update set price = 0.25, fetched_at = now() - interval '2 minutes';
  assert not asset_needs_refresh(c_id), '2-min old crypto price must not need refresh';

  update latest_prices set fetched_at = now() - interval '10 minutes' where asset_id = c_id;
  assert asset_needs_refresh(c_id), '10-min old crypto price must need refresh';

  -- 2. Provider alert warning on missing key / rate limit
  assert not record_provider_call('freecryptoapi', 0, 'FREECRYPTO_API_KEY missing'), 'alert must return false';
  assert exists (select 1 from provider_alerts where provider = 'freecryptoapi' and message like '%missing%'), 'warning must be logged';

  -- 3. An external reading may refresh a reference price but must never create a signal candidate: levels come only from
  --    the transparent candle rules, never from a third party's verdict or an invented ATR.
  update assets set is_stale = false where id = c_id;
  delete from signal_candidates where asset_id = c_id;
  update signals set status = 'stopped', closed_at = now(), published_at = now() - interval '2 days' where not is_sample;
  cand := upsert_external_quote_and_candidate(c_id, 0.26, 2.5, 'buy', 'freecryptoapi', 'FreeCryptoAPI BUY signal');
  assert cand is null, 'an external reading must not create a candidate';
  assert not exists (select 1 from signal_candidates where asset_id = c_id), 'no candidate rows from external readings';
  assert (select price = 0.25 from latest_prices where asset_id = c_id), 'the unverified external price never replaces the instrument observation';
end $$;
