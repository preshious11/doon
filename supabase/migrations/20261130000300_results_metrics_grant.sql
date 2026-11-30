-- A function called inside a view runs with the privileges of whoever reads the view, so the pure results_metrics() must be callable by signed-in users.
-- It reads no tables: it only does arithmetic on the list it is given.
grant execute on function results_metrics(jsonb) to authenticated;
