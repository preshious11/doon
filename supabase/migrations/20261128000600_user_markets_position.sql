-- Remember the order a person chose their markets in: pills and lists follow it.
alter table user_markets add column if not exists position smallint not null default 0;
