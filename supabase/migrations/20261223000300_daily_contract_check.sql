-- Daily PostgREST contract check.
-- Probes every rpc() and table the app calls via the PostgREST OpenAPI endpoint.
-- On any missing entry, inserts a row into operator_alerts (deduplicated to one
-- alert per 23 hours), which dispatch_operator_alerts() delivers to the owner's phone.
--
-- The anon key is public by design; store it once in operator_settings:
--   INSERT INTO operator_settings (key, value)
--   VALUES ('anon_key', '<your-anon-key>')
--   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
--
-- The cron job runs at 07:00 UTC daily and once at startup.

create or replace function public.check_postgrest_contract()
  returns void
  language plpgsql
  security definer
  set search_path = pg_catalog, public, extensions, pg_temp
as $$
declare
  base_url  text := 'https://etiqisoxcvfiokptdfyd.supabase.co/rest/v1';
  anon_key  text;
  spec      jsonb;
  paths     jsonb;
  missing   text[] := '{}';
  item      text;
  req_id    bigint;
  resp      record;
  headers   jsonb;
begin
  select value into anon_key from public.operator_settings where key = 'anon_key';
  if anon_key is null then
    perform public.raise_operator_alert(
      'contract_check_no_key',
      'PostgREST contract check cannot run: anon_key is not set in operator_settings.',
      'warning', interval '48 hours'
    );
    return;
  end if;

  headers := jsonb_build_object('apikey', anon_key, 'Accept', 'application/json');

  -- Fetch the OpenAPI spec; wait up to 10 s.
  select net.http_get(
    url     := base_url || '/',
    headers := headers,
    timeout_milliseconds := 10000
  ) into req_id;

  -- pg_net delivers the response asynchronously; poll for up to 15 s.
  for i in 1..15 loop
    select status_code, content::jsonb as body
      into resp
      from net._http_response
      where id = req_id;
    exit when found and resp.status_code is not null;
    perform pg_sleep(1);
  end loop;

  if resp.status_code is null or resp.status_code <> 200 then
    perform public.raise_operator_alert(
      'contract_check_fetch_failed',
      'PostgREST contract check could not fetch the OpenAPI spec (HTTP ' ||
        coalesce(resp.status_code::text, 'timeout') || ').',
      'critical', interval '23 hours'
    );
    return;
  end if;

  paths := resp.body -> 'paths';

  -- Check every rpc() the app calls.
  foreach item in array array[
    'app_status', 'current_legal', 'market_data_state', 'terms_status',
    'accept_terms', 'account_preferences', 'export_my_data', 'report_app_error',
    'delete_my_account', 'quiet_market_summary', 'new_push_installation',
    'push_binding_ack', 'revoke_push_binding', 'begin_push_enrollment',
    'complete_push_enrollment'
  ] loop
    if paths -> ('/rpc/' || item) is null then
      missing := missing || item;
    end if;
  end loop;

  -- Check every table/view the app reads.
  foreach item in array array[
    'app_copy', 'assets', 'data_sources', 'experience_levels', 'journal_entries',
    'journal_summary', 'journal_view', 'latest_prices', 'lessons', 'live_record',
    'market_alerts', 'market_context', 'news_articles', 'platforms',
    'results_equity_curve', 'results_method', 'results_strict', 'results_summary',
    'rule_lessons_current', 'signal_events', 'signal_history', 'signal_marks',
    'signal_stats', 'signals', 'watchlist_items'
  ] loop
    if paths -> ('/' || item) is null then
      missing := missing || item;
    end if;
  end loop;

  if array_length(missing, 1) > 0 then
    perform public.raise_operator_alert(
      'contract_check_missing',
      'PostgREST schema cache is missing ' || array_length(missing, 1) ||
        ' item(s) the app needs: ' || array_to_string(missing, ', ') ||
        '. Run node scripts/release/check-openapi-contract.cjs for details.',
      'critical', interval '23 hours'
    );
  end if;
end $$;
revoke all on function public.check_postgrest_contract() from public, anon, authenticated;

-- Run once immediately (catches deployment-day issues).
select public.check_postgrest_contract();

-- Schedule daily at 07:00 UTC.
select cron.schedule(
  'check-postgrest-contract',
  '0 7 * * *',
  $$select public.check_postgrest_contract()$$
);
