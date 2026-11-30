-- The "Email confirmed" / "Account verified" sheet is removed from the app. After the code is verified, people go straight into setup.
delete from app_copy where key in ('verified.title', 'verified.subtitle', 'verified.body', 'verified.button');
