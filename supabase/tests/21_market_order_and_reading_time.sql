-- test: people whose markets were saved before the order existed get an explicit order, and people with an order keep it
do $$
declare stuck uuid := gen_random_uuid(); ordered uuid := gen_random_uuid(); solo uuid := gen_random_uuid(); n int;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (stuck, 'order-a@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (ordered, 'order-b@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (solo, 'order-c@test.local', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into user_markets (user_id, asset_class, position, created_at) values
    (stuck, 'forex', 0, now() - interval '2 days'), (stuck, 'crypto', 0, now() - interval '1 day'), (stuck, 'stock', 0, now()),
    (ordered, 'forex', 1, now() - interval '2 days'), (ordered, 'crypto', 0, now()),
    (solo, 'crypto', 0, now());
  n := backfill_market_order();
  assert n = 3, 'only the three stuck rows are changed, got ' || n;
  assert (select position from user_markets where user_id = stuck and asset_class = 'forex') = 0, 'first added comes first';
  assert (select position from user_markets where user_id = stuck and asset_class = 'crypto') = 1, 'second added comes second';
  assert (select position from user_markets where user_id = stuck and asset_class = 'stock') = 2, 'third added comes third';
  assert (select position from user_markets where user_id = ordered and asset_class = 'forex') = 1, 'a chosen order is kept';
  assert (select position from user_markets where user_id = ordered and asset_class = 'crypto') = 0, 'a chosen order is kept';
  assert backfill_market_order() = 0, 'running it again changes nothing';
end $$;

-- test: reading time is words / 200, rounded up, at least one minute, and stored
do $$
declare l uuid;
begin
  assert reading_minutes_for(0) is null, 'no words, no time';
  assert reading_minutes_for(1) = 1, 'a few words is one minute';
  assert reading_minutes_for(200) = 1, '200 words is one minute';
  assert reading_minutes_for(201) = 2, '201 words rounds up to two';
  assert reading_minutes_for(1000) = 5, '1000 words is five minutes';
  assert lesson_word_count('one two  three', '[]'::jsonb) = 3, 'words are counted';
  assert lesson_word_count('one two', '[{"heading":"Three four","body":"five six seven"}]'::jsonb) = 7, 'words in sections are counted';

  insert into lessons (title, level, category, body, sections, sort_order)
  values ('Own text', 'starting', 'Basics', (select string_agg('word', ' ') from generate_series(1, 450)), '[]'::jsonb, 999) returning id into l;
  assert (select reading_minutes from lessons where id = l) = 3, '450 words is three minutes, stored';
  update lessons set body = (select string_agg('word', ' ') from generate_series(1, 90)) where id = l;
  assert (select reading_minutes from lessons where id = l) = 1, 'editing the text updates the time';

  insert into lessons (title, level, category, body, sections, sort_order, url)
  values ('Link only', 'starting', 'Basics', 'A short blurb about an article elsewhere.', '[]'::jsonb, 998, 'https://example.com/a') returning id into l;
  assert (select reading_minutes is null from lessons where id = l), 'a lesson that only links elsewhere gets no time';
end $$;
