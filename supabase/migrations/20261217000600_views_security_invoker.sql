-- Nine public views were accessible to authenticated users but lacked
-- security_invoker=true, which means their queries ran as the view owner
-- (bypassing RLS on underlying tables) instead of as the calling user.
-- Detected by test 53_schema_regression_guards.sql case 2.
--
-- ALTER VIEW ... SET (security_invoker=true) is equivalent to
-- CREATE OR REPLACE VIEW ... WITH (security_invoker=true) but avoids
-- having to repeat the full view body. All grants remain in place.

ALTER VIEW public.journal_summary      SET (security_invoker = true);
ALTER VIEW public.journal_view         SET (security_invoker = true);
ALTER VIEW public.live_record          SET (security_invoker = true);
ALTER VIEW public.results_equity_curve SET (security_invoker = true);
ALTER VIEW public.results_scope        SET (security_invoker = true);
ALTER VIEW public.results_strict       SET (security_invoker = true);
ALTER VIEW public.results_summary      SET (security_invoker = true);
ALTER VIEW public.rule_lessons_current SET (security_invoker = true);
-- signal_history is intentionally excluded: it queries signal_audit (which is
-- blocked for all app roles) and relies on running as the view owner to safely
-- expose audit data without leaking internal reasons.  Applying security_invoker
-- would break all authenticated access to signal history.
