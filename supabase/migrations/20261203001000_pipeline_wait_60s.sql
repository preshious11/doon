-- Fix pass C1: the pipeline call waited 25 seconds, while a successful run takes 15 to 22 seconds, so about a third of calls were abandoned by the caller
-- (the function kept running). The wait is now 60 seconds.
create or replace function public.invoke_run_pipeline()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  svc_key text;
  hdrs jsonb := '{"Content-Type":"application/json"}'::jsonb;
begin
  select value into svc_key from (select public.get_secret('service_role_key') as value) s;
  if svc_key is not null then
    hdrs := hdrs || jsonb_build_object('Authorization', 'Bearer ' || svc_key);
  end if;
  perform net.http_post(
    url := 'https://etiqisoxcvfiokptdfyd.supabase.co/functions/v1/run-pipeline',
    headers := hdrs,
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end $function$
;
