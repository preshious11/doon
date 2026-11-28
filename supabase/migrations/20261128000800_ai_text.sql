-- Gemini copy: the prompt lives in the backend (versioned and editable), text is written when a candidate is created so it can be
-- reviewed and edited before it is approved, and the close text is written once when a signal closes.

-- 1. Prompts: one active version per key. Editing means adding a new version and switching it on; old rows stay for the record.
create table ai_prompts (
  key text not null,
  version int not null,
  text text not null,
  is_active boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  primary key (key, version)
);
create unique index ai_prompts_one_active on ai_prompts (key) where is_active;
alter table ai_prompts enable row level security;
revoke all on ai_prompts from anon, authenticated;

insert into ai_prompts (key, version, text, is_active, notes) values ('signal_text', 1,
'You write one short explanation of a trading signal for a person who trades part time. Use only the facts you are given. Never add a number, level, date or news item that is not in the facts. Write 2 to 3 plain sentences. Talk like a calm friend explaining what they saw on the chart: what price did, why that matters, where the idea fails. Use simple words and explain any trading term in a few words. No hype, no predictions, no advice, no ''you should''. No emojis. No exclamation marks. Avoid these phrases: ''it''s important to note'', ''in conclusion'', ''delve'', ''leverage'', ''navigate'', ''landscape'', ''robust'', ''dynamic'', ''buckle up'', ''stay tuned''. Vary sentence length. Do not start with the asset name every time. For a closed signal, say what happened in the order it happened and what the result was in R, without cheering or blaming.',
 true, 'First version, written by the product owner.');

create function active_ai_prompt(p_key text) returns table (version int, text text)
language sql stable security definer set search_path = public as $$
  select p.version, p.text from ai_prompts p where p.key = p_key and p.is_active limit 1
$$;
revoke all on function active_ai_prompt(text) from public, anon, authenticated;
grant execute on function active_ai_prompt(text) to service_role;

-- 2. Where the generated text lives. Every generated text carries the prompt version that wrote it.
alter table signal_candidates
  add column ai_text text,
  add column ai_status text not null default 'pending' check (ai_status in ('pending', 'done', 'failed', 'skipped')),
  add column ai_version int,
  add column ai_facts jsonb,
  add column ai_edited_by text;
alter table signals
  add column reason_version int,
  add column close_text text,
  add column close_text_version int;

-- 3. A candidate waits up to 10 minutes for its text before it is vetted, so the text is there when a person reviews it
--    and when the signal is published. After that the plain rule text is used.
do $$
declare def text;
begin
  select pg_get_functiondef('public.vet_pending()'::regprocedure) into def;
  if def not like '%ai_status%' then
    def := replace(def, 'where status = ''pending'' and vetted_at is null and rule is not null order by created_at loop',
      'where status = ''pending'' and vetted_at is null and rule is not null and (ai_status <> ''pending'' or created_at < now() - interval ''10 minutes'') order by created_at loop');
    execute def;
  end if;

  select pg_get_functiondef('public.publish_approved()'::regprocedure) into def;
  if def not like '%ai_text%' then
    def := replace(def, 'reward_to_risk, reason, reason_beginner,', 'reward_to_risk, reason, reason_beginner, reason_version,');
    def := replace(def, 'round(abs(c.tp2 - c.entry_price) / risk, 2), c.rationale, c.rationale_beginner,',
      'round(abs(c.tp2 - c.entry_price) / risk, 2), coalesce(nullif(c.ai_text, ''''), c.rationale), c.rationale_beginner,
              case when nullif(c.ai_text, '''') is not null then c.ai_version end,');
    execute def;
  end if;
end $$;
