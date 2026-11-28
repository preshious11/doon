-- Profile > Notifications has three switches: signal alerts, market alerts and news. News is stored here; sending news
-- notifications is a separate piece of work.
alter table notification_settings add column if not exists news boolean not null default false;
