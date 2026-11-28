-- Terms of use and Privacy policy live in the backend, one row per document and version, so a new version is a new row and
-- nothing in the app has to be released. The current version is app_flags.terms_version.
create table legal_documents (
  kind text not null check (kind in ('terms', 'privacy')),
  version text not null,
  title text not null,
  updated_label text not null,
  sections jsonb not null,
  created_at timestamptz not null default now(),
  primary key (kind, version)
);
alter table legal_documents enable row level security;
revoke all on legal_documents from anon, authenticated;

insert into legal_documents (kind, version, title, updated_label, sections) values
  ('terms', '2026-11-24', 'Terms of use', 'Last updated 24 November 2026', '[{"heading":"1. What Doon is","body":"Doon publishes vetted trading signals, market alerts, news and learning content. Doon does not place trades for you and cannot access your trading accounts."},{"heading":"2. Not financial advice","body":"Signals are for information and education only. Trading carries risk and you can lose money. You are responsible for every decision you make."},{"heading":"3. Your account","body":"You must give accurate details and keep your login safe. You can delete your account at any time from Profile."},{"heading":"4. Third-party platforms","body":"Trade links open platforms we do not run. Their terms and fees apply, and Doon is not responsible for them."}]'::jsonb),
  ('privacy', '2026-11-24', 'Privacy policy', 'Last updated 27 November 2026', '[{"heading":"What we collect","body":"Your email and sign-in method (email or Google), trading level, chosen markets, platforms, watchlist and notification choices. If you allow notifications, we also keep a push token that identifies your device. We do not use analytics or advertising trackers."},{"heading":"How we use it","body":"To show you relevant signals, alerts and lessons, and to keep the app secure. We do not sell your personal data."},{"heading":"Services we use","body":"Charts are shown by TradingView inside the app, so TradingView can see the network address of your device. Push notifications are delivered through Expo and Google or Apple. Our data is hosted with Supabase."},{"heading":"Notifications","body":"We only send alerts you have turned on. You can change them at any time in Profile > Notifications."},{"heading":"Your choices","body":"You can edit your details or delete your account whenever you like. Deleting removes your personal data from our systems. To ask for a copy of your data, contact us from Profile > Help."}]'::jsonb);

-- The current version of both documents. Anyone can read it, including before they have an account (the sign-up screen needs it).
create function current_legal() returns table (kind text, version text, title text, updated_label text, sections jsonb)
language sql stable security definer set search_path = public as $$
  select d.kind, d.version, d.title, d.updated_label, d.sections
  from legal_documents d
  where d.version = (select value from app_flags where key = 'terms_version')
  order by d.kind desc
$$;
revoke all on function current_legal() from public;
grant execute on function current_legal() to anon, authenticated;

-- Sign-up carries the version the person accepted in the account's metadata. The profile records it only when it is the current
-- version, with the time taken from the database clock. Nothing else can set these columns.
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare accepted text; current_version text;
begin
  accepted := new.raw_user_meta_data ->> 'terms_version';
  select value into current_version from app_flags where key = 'terms_version';
  if accepted is not null and accepted is not distinct from current_version then
    insert into profiles (id, terms_version, terms_accepted_at) values (new.id, accepted, now());
  else
    insert into profiles (id) values (new.id);
  end if;
  insert into notification_settings (user_id) values (new.id);
  return new;
end $$;

insert into app_copy (key, locale, text, version, max_len) values
  ('legal.line.signUp', 'en', 'By tapping Sign up, you agree to Doon’s {terms} and {privacy}.', 1, 110),
  ('legal.line.signIn', 'en', 'By tapping Sign in, you agree to Doon’s {terms} and {privacy}.', 1, 110),
  ('legal.terms.link', 'en', 'Terms of use', 1, 30),
  ('legal.privacy.link', 'en', 'Privacy policy', 1, 30),
  ('legal.modal.title', 'en', 'Terms of use and Privacy policy', 1, 50),
  ('legal.modal.intro', 'en', 'Read both, then accept to continue. Signals are information, not financial advice.', 1, 110),
  ('legal.returning.title', 'en', 'Please confirm our terms', 1, 50),
  ('legal.returning.intro', 'en', 'You have not accepted the current Terms of use and Privacy policy yet. Read them and accept to keep using Doon.', 1, 140),
  ('legal.accept', 'en', 'Accept', 1, 20),
  ('legal.decline', 'en', 'Decline', 1, 20),
  ('legal.scrollHint', 'en', 'Scroll to the end to accept', 1, 40),
  ('legal.endMarker', 'en', 'End of the documents', 1, 40),
  ('legal.declined.signUp', 'en', 'To create an account, you need to accept the Terms and Privacy policy.', 1, 100),
  ('legal.saveError', 'en', 'We couldn’t save that. Check your connection and try again.', 1, 100),
  ('legal.loadError', 'en', 'We couldn’t load the documents. Check your connection and try again.', 1, 100),
  ('legal.retry', 'en', 'Try again', 1, 20),
  ('legal.signOut', 'en', 'Sign out', 1, 20)
on conflict (key, locale) do update set text = excluded.text, max_len = excluded.max_len, version = app_copy.version + 1, updated_at = now();
