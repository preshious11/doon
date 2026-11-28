-- Wording fix: "clicking" (not "tapping") in the line under Sign up and Sign in, with a straight apostrophe.

insert into app_copy (key, locale, text, version, max_len) values
  ('legal.line.signUp', 'en', 'By clicking Sign up, you agree to Doon''s {terms} and {privacy}.', 1, 110),
  ('legal.line.signIn', 'en', 'By clicking Sign in, you agree to Doon''s {terms} and {privacy}.', 1, 110),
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
