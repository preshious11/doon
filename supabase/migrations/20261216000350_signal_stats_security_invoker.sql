-- Fix: signal_stats view is missing security_invoker=true.
-- Migration 20261127000050 recreated the view without the option
-- that 20261126010000 had applied. Re-apply it here.
alter view public.signal_stats set (security_invoker = true);
