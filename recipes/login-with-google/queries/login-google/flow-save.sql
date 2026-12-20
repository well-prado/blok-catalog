INSERT INTO oidc_flows (state, nonce, code_verifier, expires_at, created_at)
VALUES (:state, :nonce, :verifier, :expiresAt, :now)
