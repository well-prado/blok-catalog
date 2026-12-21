-- The e-mail auth/issue-session@1 opens the session for, as one row always: the current e-mail of the @blok/auth user
-- this provider account was linked to before (so a Google account that changed its e-mail stays the same user);
-- else the (verified) e-mail the provider gave, which finds the user who already has it or makes a new one.
SELECT COALESCE(
  (SELECT u.email FROM user_identities i JOIN blok_auth_users u ON u.id = i.user_id
   WHERE i.issuer = :issuer AND i.subject = :subject),
  :email
) AS email
