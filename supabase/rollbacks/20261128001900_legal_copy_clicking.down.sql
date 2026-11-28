-- Rolls back 20261128001900_legal_copy_clicking.sql: the two lines go back to "tapping".
update app_copy set text = 'By tapping Sign up, you agree to Doon’s {terms} and {privacy}.' where key = 'legal.line.signUp';
update app_copy set text = 'By tapping Sign in, you agree to Doon’s {terms} and {privacy}.' where key = 'legal.line.signIn';
delete from supabase_migrations.schema_migrations where version = '20261128001900';
