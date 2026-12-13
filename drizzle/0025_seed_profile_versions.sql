-- Profile versions start with what the profile already holds: version 1 is a
-- snapshot of the bio (app_settings key user_profile_bio) and the questions in
-- user_profile_qa, unlocked, so the first edit within the window updates it in
-- place like any other version (decideSnapshot). A profile that has never had
-- content gets no version: the first write that gives it content adds one.
INSERT INTO profile_versions (id, version_number, bio, qa, created_at, updated_at, locked_at)
SELECT
  'pv-initial',
  1,
  COALESCE((SELECT value FROM app_settings WHERE key = 'user_profile_bio'), ''),
  (
    SELECT json_group_array(json_object('position', position, 'question', question, 'answer', answer))
    FROM (SELECT position, question, answer FROM user_profile_qa ORDER BY position)
  ),
  CAST(unixepoch('subsec') * 1000 AS INTEGER),
  CAST(unixepoch('subsec') * 1000 AS INTEGER),
  NULL
WHERE COALESCE((SELECT value FROM app_settings WHERE key = 'user_profile_bio'), '') <> ''
  OR EXISTS (SELECT 1 FROM user_profile_qa);
