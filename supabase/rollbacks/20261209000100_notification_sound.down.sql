do $$
declare def text;
begin
  select pg_get_functiondef('public.dispatch_pending_pushes()'::regprocedure) into def;
  def := replace(def, '''sound'', ''alert.wav''', '''sound'', ''default''');
  def := replace(def, 'then ''alerts-v2'' else ''signals-v2'' end', 'then ''alerts'' else ''signals'' end');
  execute def;
end $$;
