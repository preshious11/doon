-- 1. Market order. People who chose their markets before the order was remembered have every market at position 0. Give them an order
--    from the time each market was added (the order they already see), so it is explicit and can be reordered.
create function backfill_market_order() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with stuck as (
    select user_id from user_markets group by user_id having count(*) > 1 and count(distinct position) = 1
  ), ranked as (
    select m.id, (row_number() over (partition by m.user_id order by m.created_at, m.asset_class::text) - 1)::smallint as pos
    from user_markets m join stuck s on s.user_id = m.user_id
  )
  update user_markets m set position = r.pos from ranked r where m.id = r.id;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function backfill_market_order() from public, anon, authenticated;

select backfill_market_order();

-- 2. Reading time comes from the number of words in the lesson, at about 200 words a minute, rounded up, never less than one minute.
--    A lesson that only links to an article elsewhere has a short blurb, not the article, so it gets no time rather than a wrong one.
create function lesson_word_count(p_body text, p_sections jsonb) returns int
language sql immutable as $$
  select coalesce(array_length(regexp_split_to_array(nullif(trim(concat_ws(' ', p_body,
    (select string_agg(v #>> '{}', ' ') from jsonb_path_query(coalesce(p_sections, '[]'::jsonb), 'strict $.** ? (@.type() == "string")') v))), ''), '\s+'), 1), 0)
$$;

create function reading_minutes_for(p_words int) returns int
language sql immutable as $$
  select case when p_words is null or p_words <= 0 then null else greatest(1, ceil(p_words / 200.0)::int) end
$$;

create function set_lesson_reading_minutes() returns trigger language plpgsql as $$
begin
  if new.url is not null and coalesce(jsonb_array_length(new.sections), 0) = 0 then
    new.reading_minutes := null;
  else
    new.reading_minutes := reading_minutes_for(lesson_word_count(new.body, new.sections));
  end if;
  return new;
end $$;
create trigger lessons_reading_minutes before insert or update of body, sections, url on lessons for each row execute function set_lesson_reading_minutes();

update lessons set body = body;

-- Helpers for the database only.
revoke all on function lesson_word_count(text, jsonb), reading_minutes_for(int), set_lesson_reading_minutes() from public, anon, authenticated;
