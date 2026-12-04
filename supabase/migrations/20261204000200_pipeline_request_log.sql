-- A record of every pipeline call and what became of it, kept beyond the six hours the HTTP log keeps, so the timeout rate over a full day can be read.
create table if not exists pipeline_requests (
  request_id bigint primary key,
  requested_at timestamptz not null default now(),
  status_code int,
  timed_out boolean,
  error_msg text,
  answered_at timestamptz
);
create index if not exists pipeline_requests_at on pipeline_requests (requested_at);
alter table pipeline_requests enable row level security;
revoke all on pipeline_requests from public, anon, authenticated;

create or replace function invoke_run_pipeline() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  svc_key text;
  hdrs jsonb := '{"Content-Type":"application/json"}'::jsonb;
  rid bigint;
begin
  select value into svc_key from (select public.get_secret('service_role_key') as value) s;
  if svc_key is not null then
    hdrs := hdrs || jsonb_build_object('Authorization', 'Bearer ' || svc_key);
  end if;
  rid := net.http_post(
    url := 'https://etiqisoxcvfiokptdfyd.supabase.co/functions/v1/run-pipeline',
    headers := hdrs,
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  insert into pipeline_requests (request_id) values (rid) on conflict do nothing;
end $$;

create or replace function reconcile_pipeline_requests() returns integer
language plpgsql security definer set search_path = public, net as $$
declare n int;
begin
  update pipeline_requests p set status_code = r.status_code, timed_out = coalesce(r.timed_out, false), error_msg = r.error_msg, answered_at = now()
  from net._http_response r where r.id = p.request_id and p.answered_at is null;
  get diagnostics n = row_count;
  delete from pipeline_requests where requested_at < now() - interval '30 days';
  return n;
end $$;
revoke all on function reconcile_pipeline_requests() from public, anon, authenticated;
select cron.schedule('reconcile-pipeline-requests', '* * * * *', $$select reconcile_pipeline_requests()$$);

-- Per day: calls, answered, timed out and the share that timed out.
create or replace view pipeline_timeout_report as
select (requested_at at time zone 'UTC')::date as day, count(*) as calls, count(*) filter (where answered_at is not null) as answered,
  count(*) filter (where timed_out) as timed_out,
  round(100.0 * count(*) filter (where timed_out) / nullif(count(*) filter (where answered_at is not null), 0), 1) as timed_out_percent
from pipeline_requests group by 1 order by 1 desc;
revoke all on pipeline_timeout_report from public, anon, authenticated;
