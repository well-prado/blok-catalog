-- The sign-in this state started, as one row always: found is 0 for a state this app never made, or one that expired
-- or was used.
SELECT COUNT(*) AS found, COALESCE(MAX(nonce), '') AS nonce, COALESCE(MAX(code_verifier), '') AS verifier
FROM oidc_flows WHERE state = :state AND expires_at > :now
