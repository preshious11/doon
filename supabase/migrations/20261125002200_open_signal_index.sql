-- Sample signals must never block a real one. The one-open-signal rule now applies to real signals only.
drop index one_open_signal;
create unique index one_open_signal on signals (asset_id, direction, timeframe)
  where status in ('active', 'tp1_hit', 'tp2_hit') and not is_sample;
