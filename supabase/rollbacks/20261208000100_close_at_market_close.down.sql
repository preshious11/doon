select cron.unschedule('close-at-market-close');
drop function if exists close_signals_at_market_close();
drop function if exists last_market_close(text, text, timestamptz);
