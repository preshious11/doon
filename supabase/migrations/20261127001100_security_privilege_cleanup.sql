-- Security audit cleanup: least privilege for the public API roles.
--  1. Helper functions (rule maths, parsers, trigger functions) were executable by everyone through /rest/v1/rpc.
--     The pure ones (ema_series, rule_*, parse_*) accept arbitrary arrays or JSON, so an anonymous caller could burn
--     database CPU. Only delete_my_account is meant to be called by the app.
--  2. Supabase grants TRUNCATE, TRIGGER and REFERENCES on every table to anon and authenticated by default. The API never
--     uses them, but TRUNCATE ignores row-level security, so they are removed and made the default for new objects.

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function delete_my_account() to authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

revoke truncate, trigger, references on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate, trigger, references on tables from anon, authenticated;
