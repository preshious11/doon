-- Only candidates made by the collector wait for their generated text. Anything else (manual, external, tests) is not held up.
alter table signal_candidates alter column ai_status set default 'skipped';

do $$
declare def text;
begin
  select pg_get_functiondef('public.collect_candidates()'::regprocedure) into def;
  if def not like '%ai_status%' then
    def := replace(def, 'candle_open_time, atr, rationale, rationale_beginner)', 'candle_open_time, atr, rationale, rationale_beginner, ai_status)');
    def := replace(def, 'found.atr, found.rationale, found.rationale_beginner)', 'found.atr, found.rationale, found.rationale_beginner, ''pending'')');
    execute def;
  end if;
end $$;
