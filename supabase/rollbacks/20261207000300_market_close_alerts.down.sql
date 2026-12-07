select cron.unschedule('announce-market-closes');
drop function if exists announce_market_closes(timestamptz);
delete from market_alerts where kind = 'market_close';
alter table market_alerts drop constraint if exists market_alerts_kind_check;
alter table market_alerts add constraint market_alerts_kind_check check (kind in ('sharp_move', 'broad_move', 'economic_event', 'feed_health'));
