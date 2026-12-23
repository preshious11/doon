-- Unblock fix: add the two helpers that terms_eligible_for() calls.
-- terms_eligible_for/terms_eligible/terms_status already exist in production
-- (created by 20261223000100) but throw at runtime because these two functions
-- from 20261215000800 were never applied. No RLS or policy changes.

create or replace function public.lock_terms_shared()
  returns void
  language plpgsql
  security definer
  set search_path = pg_catalog, public, pg_temp
as $$
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'terms_read_committed_required';
  end if;
  perform pg_advisory_xact_lock_shared(108, 1);
end $$;
revoke all on function public.lock_terms_shared() from public, anon, authenticated, service_role;

create or replace function public.valid_terms_version(v text)
  returns boolean
  language sql
  stable
  security definer
  set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(
    v <> '' and v = btrim(v) and length(v) <= 64 and (
      select count(*) = 2
      from public.legal_documents d
      where d.version = v
        and d.kind in ('terms', 'privacy')
        and btrim(d.title) <> ''
        and btrim(d.updated_label) <> ''
        and jsonb_typeof(d.sections) = 'array'
        and d.sections <> '[]'::jsonb
        and not exists (
          select from jsonb_array_elements(
            case when jsonb_typeof(d.sections) = 'array'
                 then d.sections else '[]'::jsonb end
          ) s
          where jsonb_typeof(s) <> 'object'
            or jsonb_typeof(s -> 'heading') is distinct from 'string'
            or jsonb_typeof(s -> 'body')    is distinct from 'string'
            or btrim(s ->> 'heading') = ''
            or btrim(s ->> 'body')    = ''
        )
    ), false)
$$;
revoke all on function public.valid_terms_version(text) from public, anon, authenticated, service_role;
