-- Rolls back 20261128001500_market_order_and_reading_time.sql.
-- Market order: the rows the backfill changed are put back to their earlier positions (all were 0).
update public.user_markets set position = 0 where id = '19586907-3052-4058-b9ac-04eac1ecc503';
update public.user_markets set position = 0 where id = '3bc1211d-3bdf-4914-8549-aa9b78347640';
update public.user_markets set position = 0 where id = '4b1bc77e-59d6-45ad-a291-4dc64af79d38';
update public.user_markets set position = 0 where id = '515ba998-ca5a-42b5-8a1b-979308d2f918';
update public.user_markets set position = 0 where id = '53dedc29-0ee2-449f-bddc-72a60def4027';
update public.user_markets set position = 0 where id = '55e40d51-1450-4887-8b00-410802feffee';
update public.user_markets set position = 0 where id = '5b6a9dd8-4dd0-40b2-979d-81f4cbe998d3';
update public.user_markets set position = 0 where id = '82a35662-5fb4-49aa-838e-de7ae7ffbc46';
update public.user_markets set position = 0 where id = '99d2627c-b07f-4945-85cf-6e6a5afc1e08';
update public.user_markets set position = 0 where id = 'aee1e16b-cb0e-43aa-8526-2a1c1448b583';
update public.user_markets set position = 0 where id = 'ba042e7d-5ccb-4668-9c96-809da5d3b825';
update public.user_markets set position = 0 where id = 'd524b147-9eb9-4c1b-a2f2-db3b314c6090';
update public.user_markets set position = 0 where id = 'f6aaeca5-3c8a-441b-903d-692649040cf5';
-- Reading time: every lesson gets back the value it had.
drop trigger if exists lessons_reading_minutes on public.lessons;
drop function if exists public.set_lesson_reading_minutes();
drop function if exists public.reading_minutes_for(int);
drop function if exists public.lesson_word_count(text, jsonb);
drop function if exists public.backfill_market_order();
update public.lessons set reading_minutes = null where id = '0d047367-8ee4-49d2-b8e5-b002c907e671';
update public.lessons set reading_minutes = null where id = '2a92bc48-f5cd-402c-84f8-8c58cf65453e';
update public.lessons set reading_minutes = null where id = '472728b9-120e-4e45-9610-7890c470fa7a';
update public.lessons set reading_minutes = null where id = '4a61d21d-872d-4cf1-8e15-f20baecd6e1a';
update public.lessons set reading_minutes = null where id = '54754445-86df-48ed-823d-4481601c766e';
update public.lessons set reading_minutes = null where id = '8e8268a2-917a-4e1c-9737-c70195068de0';
update public.lessons set reading_minutes = null where id = '8f3ca7b7-d724-49f1-9549-673da592ec01';
update public.lessons set reading_minutes = null where id = '9aa4f418-ce1c-415a-ac7d-1c64d3a280af';
update public.lessons set reading_minutes = null where id = 'db500f35-1b68-4d0d-bbd4-6e7ccbcaea8b';
update public.lessons set reading_minutes = null where id = 'dcf52879-bed5-4225-84c1-d4b309627312';
update public.lessons set reading_minutes = null where id = 'e3ce2dce-e6e3-437e-8d1c-164c5b2c50a5';
update public.lessons set reading_minutes = null where id = 'e7df4eb8-451a-40e1-b90c-c7565b4de443';
update public.lessons set reading_minutes = null where id = 'e996cd74-1cd5-4d31-aac5-13fcf84d2301';
update public.lessons set reading_minutes = null where id = 'ec4fd3d0-bb9a-40a5-94d6-1e8f5124a376';
update public.lessons set reading_minutes = null where id = 'fa4568f2-9f70-44cc-87e1-3b0dd6f8d03a';
update public.lessons set reading_minutes = null where id = 'fa9d0a65-835a-4f3d-a9d3-51fed9dd1eb5';
delete from supabase_migrations.schema_migrations where version = '20261128001500';
