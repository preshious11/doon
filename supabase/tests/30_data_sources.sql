-- test: the credits page has its four sources, links are https only, and the text claims no permission
do $$
declare bad text;
begin
  assert (select count(*) from data_sources) >= 4, 'the four sources are there';
  assert exists (select 1 from data_sources where name = 'Twelve Data' and credit = 'Data provided by Twelve Data'), 'Twelve Data is credited as it asks';
  assert exists (select 1 from data_sources where name = 'Alternative.me' and credit like '%Source: Alternative.me%'), 'Alternative.me is credited';
  assert exists (select 1 from data_sources where name = 'TradingView'), 'TradingView is credited';
  assert exists (select 1 from data_sources where credit like '%Binance%' and credit like '%Bybit%' and credit like '%Gate%'), 'the exchanges are named';
  select string_agg(id, ', ') into bad from data_sources where credit ~* 'permission|licen[cs]ed|authori[sz]ed|partner|official|approved|endorsed';
  assert bad is null, 'no credit may claim a permission we do not have: ' || coalesce(bad, '');
  begin
    insert into data_sources (id, sort_order, name, credit, url) values ('x', 99, 'x', 'x', 'http://insecure.example');
    assert false, 'a link must be https';
  exception when check_violation then null; end;
  assert has_table_privilege('authenticated', 'data_sources', 'SELECT') and not has_table_privilege('authenticated', 'data_sources', 'INSERT') and not has_table_privilege('anon', 'data_sources', 'SELECT'), 'read only for signed-in people';
end $$;
