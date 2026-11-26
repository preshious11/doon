-- Add AI enrichment tracking and grant permissions to service_role for edge pipeline runner.

alter table signals add column if not exists ai_enriched boolean not null default false;
alter table signal_candidates add column if not exists ai_enriched boolean not null default false;

grant execute on function run_alert_detector(timestamptz), detect_move_alerts(timestamptz), detect_event_alerts(timestamptz), dispatch_pending_pushes() to service_role;
