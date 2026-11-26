-- Daily Twelve Data credit estimate for the current asset list. One credit is one symbol per call. Each asset is
-- fetched once per closed hourly candle while its market is open (24 on a forex weekday, 7 for stocks and ETF
-- proxies), plus one daily candle. assert_credit_budget() fails loudly when the plan is over budget.
create function daily_credit_estimate() returns table (grp text, assets int, credits_per_asset int, credits int, tier1 boolean)
language sql stable security definer set search_path = public as $$
  with t as (
    select a.id,
      case when a.asset_class = 'stock' or a.kind = 'proxy' then 'US stocks and ETF proxies (7 hourly + 1 daily)' else 'Forex and gold (24 hourly + 1 daily)' end grp,
      case when a.asset_class = 'stock' or a.kind = 'proxy' then 8 else 25 end per_asset,
      exists (select 1 from signals s where s.asset_id = a.id and s.status in ('active', 'tp1_hit', 'tp2_hit'))
        or exists (select 1 from watchlist_items w where w.asset_id = a.id) as tier1
    from assets a where a.is_active and a.quote_provider = 'twelvedata'
  )
  select grp, count(*)::int, max(per_asset), (count(*) * max(per_asset))::int, tier1 from t group by grp, tier1 order by tier1 desc, grp
$$;

create function assert_credit_budget() returns text
language plpgsql stable security definer set search_path = public as $$
declare
  lim provider_limits;
  total int; other int; reserve int;
begin
  select * into lim from provider_limits where provider = 'twelvedata';
  select coalesce(sum(credits), 0) into total from daily_credit_estimate();
  select coalesce(sum(credits), 0) into other from daily_credit_estimate() where not tier1;
  reserve := lim.per_day * lim.reserve_pct / 100;
  if total > lim.per_day then
    raise exception 'Twelve Data plan needs % credits a day, over the % limit', total, lim.per_day;
  end if;
  if other > lim.per_day - reserve then
    raise exception 'Twelve Data plan needs % credits a day outside Tier 1, over the % budget', other, lim.per_day - reserve;
  end if;
  return 'ok: ' || total || ' of ' || lim.per_day || ' credits a day planned (' || other || ' outside Tier 1, budget ' || (lim.per_day - reserve) || ')';
end $$;
revoke all on function daily_credit_estimate(), assert_credit_budget() from public, anon, authenticated;
