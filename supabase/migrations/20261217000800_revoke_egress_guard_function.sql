-- check_egress_guard() was created by migration 20261215000200 without a REVOKE,
-- leaving it callable by any role (public execute grant is on by default).
-- This migration closes that gap.  The function is called only by the pg_cron job
-- ('egress-guard') which runs as the migration owner, so no app role needs EXECUTE.

REVOKE ALL ON FUNCTION public.check_egress_guard() FROM public, anon, authenticated;
