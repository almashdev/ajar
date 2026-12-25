-- REQ-114: "Continue with your Almash account" shows on the sign-in page. The Almash side is on for Ajar since Dec 25.
-- Off again at once: the Admin setting "Sign-in page: show ..." (almash_login_on).
update app.setting set value = 'true' where key = 'almash_login_on';
update app.schema_marker set version = 167, applied_at = now();
