-- The Settings toggle that was meant to reopen passkey registration is gone:
-- signed out, Auth.js never registers a passkey for an email whose user row
-- exists, so it could not reopen anything (see isRegistrationAllowed). Its
-- stored value would otherwise live on in every export as a setting that no
-- longer exists. Ignored when the key was never written.
DELETE FROM app_settings WHERE key = 'registration_enabled';
