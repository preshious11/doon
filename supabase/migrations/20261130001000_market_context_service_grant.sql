-- The run-pipeline function writes the sentiment value as the service role, which needs its own privileges on the new table.
grant select, insert, update on market_context to service_role;
