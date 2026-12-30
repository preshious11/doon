-- Unblock DataGate: three columns the app selects are missing from production
-- (all from 20261215001000 which was never applied). PostgREST returns an error
-- for unknown columns, causing check() to throw and DataGate to show 'error'.
--
-- signals.market_data_pending_reason  — selected in loadCatalogue
-- latest_prices.observed_at           — selected via assets(latest_prices(...))
-- signal_marks.observed_at            — selected in loadCatalogue

alter table public.latest_prices
  add column if not exists observed_at timestamptz,
  add column if not exists observation_source text;

alter table public.signal_marks
  add column if not exists observed_at timestamptz;

alter table public.signals
  add column if not exists market_data_pending_reason text;
