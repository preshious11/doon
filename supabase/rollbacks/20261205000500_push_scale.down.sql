drop index if exists notification_log_user_sent, notification_log_ref_user, notification_log_pending, push_deliveries_status, push_deliveries_request;
delete from vetting_settings where key = 'push_batches_per_run';
-- Restore dispatch_pending_pushes() and the receipts limit by re-running the function bodies from 20261203001100_push_delivery.sql.
