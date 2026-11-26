-- Doon base schema (Backend Schema document, phase 4).
-- Row-level security is on for every table. Users write only their own choices;
-- the worker uses the service key, which bypasses RLS.

create extension if not exists pgcrypto;

-- Fixed value lists -------------------------------------------------------
create type asset_class as enum ('crypto', 'forex', 'stock', 'index', 'commodity');
create type direction as enum ('buy', 'sell');
create type timeframe as enum ('15m', '1h', '4h', '1d');
create type signal_status as enum ('active', 'tp1_hit', 'tp2_hit', 'tp3_hit', 'stopped', 'expired', 'cancelled');
create type signal_event_kind as enum ('published', 'tp1_hit', 'tp2_hit', 'tp3_hit', 'stopped', 'expired', 'cancelled');
create type candidate_status as enum ('pending', 'accepted', 'rejected');
create type notification_kind as enum ('new_signal', 'signal_update', 'market_alert');

-- Experience levels are a table, not an enum, because the final list is still to be confirmed.
create table experience_levels (
  id text primary key,
  label text not null,
  sort_order int not null default 0
);
insert into experience_levels (id, label, sort_order) values
  ('starting', 'Just getting started', 1),
  ('consistent', 'Building consistency', 2),
  ('experienced', 'Experienced trader', 3),
  ('expert', 'Full Time/Expert trader', 4);

create function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- Catalogue ---------------------------------------------------------------
create table assets (
  id uuid primary key default gen_random_uuid(),
  symbol text not null unique,
  name text not null,
  asset_class asset_class not null,
  icon_url text,
  price_decimals int not null default 2,
  shows_currency_symbol boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table platforms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  logo_url text,
  link_template text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table platform_assets (
  id uuid primary key default gen_random_uuid(),
  platform_id uuid not null references platforms(id) on delete cascade,
  asset_id uuid not null references assets(id) on delete cascade,
  platform_symbol text not null,
  created_at timestamptz not null default now(),
  unique (platform_id, asset_id)
);

create table latest_prices (
  asset_id uuid primary key references assets(id) on delete cascade,
  price numeric(28, 10) not null,
  change_24h_pct numeric(10, 4),
  fetched_at timestamptz not null default now()
);

-- User tables -------------------------------------------------------------
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  experience_level text references experience_levels(id),
  onboarding_step int not null default 0,
  onboarding_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table user_markets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  asset_class asset_class not null,
  created_at timestamptz not null default now(),
  unique (user_id, asset_class)
);

create table user_platforms (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  platform_id uuid not null references platforms(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, platform_id)
);

create table watchlist_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  asset_id uuid not null references assets(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, asset_id)
);

create table notification_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  new_signals boolean not null default true,
  signal_updates boolean not null default true,
  market_alerts boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null,
  device_platform text not null check (device_platform in ('ios', 'android')),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, token)
);

-- Signal pipeline ---------------------------------------------------------
create table sources (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null check (kind in ('rss', 'reddit', 'api', 'news')),
  url text,
  trust_tier int not null default 1,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table signal_candidates (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references sources(id),
  asset_id uuid references assets(id),
  direction direction,
  entry_price numeric(28, 10),
  stop_loss numeric(28, 10),
  tp1 numeric(28, 10),
  tp2 numeric(28, 10),
  tp3 numeric(28, 10),
  timeframe timeframe,
  source_ref text,
  status candidate_status not null default 'pending',
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table signals (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets(id),
  direction direction not null,
  timeframe timeframe not null,
  entry_price numeric(28, 10) not null,
  stop_loss numeric(28, 10) not null,
  tp1 numeric(28, 10) not null,
  tp2 numeric(28, 10),
  tp3 numeric(28, 10),
  reward_to_risk numeric(8, 2),
  reason text,
  reason_beginner text,
  status signal_status not null default 'active',
  published_at timestamptz not null default now(),
  expires_at timestamptz,
  closed_at timestamptz,
  result_pct numeric(10, 4),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint signal_levels_valid check (
    (direction = 'buy'  and stop_loss < entry_price and tp1 > entry_price
       and (tp2 is null or tp2 > tp1) and (tp3 is null or tp3 > coalesce(tp2, tp1)))
    or
    (direction = 'sell' and stop_loss > entry_price and tp1 < entry_price
       and (tp2 is null or tp2 < tp1) and (tp3 is null or tp3 < coalesce(tp2, tp1)))
  )
);
-- One open signal per asset, direction and timeframe.
create unique index one_open_signal on signals (asset_id, direction, timeframe)
  where status in ('active', 'tp1_hit', 'tp2_hit');

create table signal_sources (
  signal_id uuid not null references signals(id),
  source_id uuid not null references sources(id),
  primary key (signal_id, source_id)
);

create table signal_events (
  id uuid primary key default gen_random_uuid(),
  signal_id uuid not null references signals(id),
  kind signal_event_kind not null,
  price numeric(28, 10),
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table vetting_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  value text not null,
  asset_class asset_class,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (key, asset_class)
);

-- Content -----------------------------------------------------------------
create table news_articles (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references sources(id),
  title text not null,
  summary text,
  url text not null,
  category text,
  published_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table news_article_assets (
  article_id uuid not null references news_articles(id) on delete cascade,
  asset_id uuid not null references assets(id) on delete cascade,
  primary key (article_id, asset_id)
);

create table market_alerts (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid references assets(id),
  asset_class asset_class,
  headline text not null,
  change_pct numeric(10, 4),
  window_minutes int,
  article_id uuid references news_articles(id),
  signal_id uuid references signals(id),
  created_at timestamptz not null default now()
);

create table lessons (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  level text references experience_levels(id),
  category text,
  reading_minutes int,
  body text not null,
  cover_url text,
  glossary_term text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table notification_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind notification_kind not null,
  ref_id uuid,
  sent_at timestamptz not null default now()
);

-- Indexes -----------------------------------------------------------------
create index signals_status_published on signals (status, published_at desc);
create index signals_asset on signals (asset_id);
create index watchlist_asset on watchlist_items (asset_id);
create index news_article_assets_asset on news_article_assets (asset_id);
create index signal_events_signal on signal_events (signal_id);

-- updated_at triggers -----------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['assets','platforms','profiles','notification_settings','sources',
    'signal_candidates','signals','vetting_settings','lessons'] loop
    execute format('create trigger %I_updated before update on %I for each row execute function set_updated_at()', t, t);
  end loop;
end $$;

-- Signals and events are never deleted -------------------------------------
create function forbid_delete() returns trigger language plpgsql as $$
begin raise exception 'Signals and their events are never deleted'; end $$;
create trigger signals_no_delete before delete on signals for each row execute function forbid_delete();
create trigger signal_events_no_delete before delete on signal_events for each row execute function forbid_delete();

-- New account: create profile and default notification settings ------------
create function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id) values (new.id);
  insert into notification_settings (user_id) values (new.id);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- Row-level security ------------------------------------------------------
-- Own rows: read and write.
do $$
declare t text;
begin
  foreach t in array array['user_markets','user_platforms','watchlist_items','push_tokens'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t || '_own', t);
  end loop;
end $$;

alter table profiles enable row level security;
create policy profiles_own on profiles for all to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

alter table notification_settings enable row level security;
create policy notification_settings_own on notification_settings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Catalogue and content: signed-in users read only.
do $$
declare t text;
begin
  foreach t in array array['experience_levels','assets','platforms','platform_assets','latest_prices',
    'signals','signal_events','news_articles','news_article_assets','market_alerts','lessons'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select to authenticated using (true)', t || '_read', t);
  end loop;
end $$;

-- No policies at all for: sources, signal_candidates, signal_sources,
-- vetting_settings, notification_log. Only the worker (service key) can touch them.
alter table sources enable row level security;
alter table signal_candidates enable row level security;
alter table signal_sources enable row level security;
alter table vetting_settings enable row level security;
alter table notification_log enable row level security;
