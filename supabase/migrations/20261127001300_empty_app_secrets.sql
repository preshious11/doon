-- The pipeline now reads its keys from Vault (checked on a live run). Remove the plain-text copies.
delete from app_secrets;
comment on table app_secrets is 'Retired: secrets live in Supabase Vault and are read with get_secret().';
