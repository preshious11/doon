-- Pushes use the Doon sound: they go to the new Android channels (signals-v2, alerts-v2, created by the app with the sound) and name it.
do $$
declare def text;
begin
  select pg_get_functiondef('public.dispatch_pending_pushes()'::regprocedure) into def;
  if def like '%''sound'', ''default''%' then
    def := replace(def, '''sound'', ''default''', '''sound'', ''alert.wav''');
    def := replace(def, 'then ''alerts'' else ''signals'' end', 'then ''alerts-v2'' else ''signals-v2'' end');
    execute def;
  end if;
end $$;
