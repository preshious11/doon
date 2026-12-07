-- The edge function writes the request log with the service role, which had no right on the new table, so every log row was dropped. It can now add and read rows.
grant select, insert on ai_requests to service_role;
