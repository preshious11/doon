-- Apply caller privileges and RLS to the active per-account statistics view.
alter view public.signal_stats set (security_invoker = true);
