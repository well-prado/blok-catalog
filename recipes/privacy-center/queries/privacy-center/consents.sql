-- Every purpose the app asks consent for, with the user's current decision (the latest row of
-- blok_privacy_consents, @blok/privacy): state is granted, revoked or unset; outdated is 1 when
-- the decision was made under older terms than the purpose's terms_version.
SELECT p.purpose, p.title, p.description, p.terms_version AS "termsVersion", d.at AS "decidedAt",
       d.terms_version AS "decidedTerms",
       CASE WHEN d.granted = 1 THEN 'granted' WHEN d.granted = 0 THEN 'revoked' ELSE 'unset' END AS state,
       CASE WHEN d.terms_version IS NOT NULL AND d.terms_version <> p.terms_version THEN 1 ELSE 0 END AS outdated
FROM privacy_center_purposes p
LEFT JOIN blok_privacy_consents d ON d.id = (
  SELECT c.id FROM blok_privacy_consents c
  WHERE c.subject = :subject AND c.purpose = p.purpose
  ORDER BY c.at DESC, c.id DESC LIMIT 1
)
ORDER BY p.position, p.purpose
