-- Signal pipeline (Part B) schema. Uses the existing signal_candidates, vetting_settings, signal_events, signals and
-- signal_sources tables; this file only adds what they lack.

alter type signal_event_kind add value if not exists 'entry_reached';
alter type signal_event_kind add value if not exists 'manual_closed';

-- Where a candidate sits: collected (pending, not yet vetted) -> vetted (vetted_at set, waiting for a person) ->
-- accepted (a person approved it) -> published (published_signal_id set), or rejected with a reason at any step.
alter table signal_candidates
  add column rule text,
  add column candle_open_time timestamptz,
  add column atr numeric(28, 10),
  add column rationale text,
  add column rationale_beginner text,
  add column vetted_at timestamptz,
  add column vet_notes jsonb,
  add column reviewed_by text,
  add column reviewed_at timestamptz,
  add column published_signal_id uuid references signals(id);

-- The same rule never writes two candidates for the same candle.
create unique index signal_candidates_once on signal_candidates (asset_id, timeframe, rule, candle_open_time);
create index signal_candidates_queue on signal_candidates (status, vetted_at);

-- Which candles each rule has already looked at, so a candle is evaluated once.
create table rule_runs (
  asset_id uuid not null references assets(id) on delete cascade,
  timeframe timeframe not null,
  candle_open_time timestamptz not null,
  ran_at timestamptz not null default now(),
  primary key (asset_id, timeframe, candle_open_time)
);
alter table rule_runs enable row level security;
revoke all on rule_runs from anon, authenticated;

alter table signals
  add column candidate_id uuid references signal_candidates(id),
  add column rule text,
  add column entry_reached_at timestamptz,
  add column last_checked_candle timestamptz,
  add column if not exists result_r numeric(8, 2),
  add column close_note text;
create unique index signals_one_per_candidate on signals (candidate_id) where candidate_id is not null;

alter table signal_events add column note text;

insert into sources (name, kind, url, trust_tier) values ('Doon rules', 'api', null, 1);

-- Default vetting settings. asset_class null means every market. A row for a class overrides the default.
insert into vetting_settings (key, value, asset_class) values
  ('min_reward_to_risk_tp2', '1.5', null),
  ('min_stop_atr', '0.5', null),
  ('max_stop_atr', '3', null),
  ('cooldown_hours', '12', null),
  ('max_active_signals', '8', null),
  ('max_candidate_age_bars', '2', null),
  ('max_price_drift_atr', '0.5', null),
  ('signal_lifetime_bars', '20', null);
