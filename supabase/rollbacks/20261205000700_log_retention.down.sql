select cron.unschedule('prune-logs');
drop function if exists public.prune_logs();
