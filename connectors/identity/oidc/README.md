# oidc

Sign users in with any OpenID Connect provider: Google, Microsoft (Entra ID), Apple, or your own issuer (Keycloak,
Auth0, Okta, Zitadel...). Authorization code flow with PKCE S256; the id_token is checked against the issuer's keys
on `node:crypto` alone (no SDK, no JWT package).

| Node | Implements | What it does |
|---|---|---|
| `oidc/authorize-url@1` | `identity/authorize-url@1` | The sign-in URL: `{redirectUri, state, codeVerifier?, scopes?, nonce?, prompt?, loginHint?, responseMode?, extraParams?}` → `{url, codeVerifier, codeChallenge}`. With no `codeVerifier` it makes one: keep it with `state` (server side) for the callback. |
| `oidc/exchange-code@1` | `identity/exchange-code@1` | The callback: `{code, redirectUri, codeVerifier?, nonce?}` → `{subject, issuer, email?, emailVerified, name?, picture?, tokens: {accessToken, refreshToken?, idToken?, expiresIn?}}` |
| `oidc/refresh@1` | | `{refreshToken, scopes?}` → `{tokens, subject?}` |

`subject` is the provider's stable user id, unique only with `issuer`: link accounts by `(issuer, subject)`, never by
e-mail alone, and trust `email` for an existing account only when `emailVerified` is true.

## Connection

`oidc`, provider `oidc`. Give `issuer` or `preset`:

| field | |
|---|---|
| `issuer` | The issuer URL; `<issuer>/.well-known/openid-configuration` is read for the endpoints and the JWKS. It is this connector's `apiBase`: point it at the fake, or at a self-hosted provider. |
| `preset` | `google` → `https://accounts.google.com`; `microsoft` → `https://login.microsoftonline.com/<tenant>/v2.0`; `apple` → `https://appleid.apple.com` |
| `tenant` | `microsoft` only: a tenant id or domain, or `common` (default), `organizations`, `consumers`. With `common` the issuer is Microsoft's `{tenantid}` template, filled from the id_token's `tid`. |
| `clientId` | The OAuth client id (Apple: the Services ID). The id_token's `aud` must hold it. |
| `clientSecret` | Optional (secret), sent as `client_secret_post`. None for a public client on PKCE alone. |
| `teamId`, `keyId`, `privateKey` | Apple only, all three: `privateKey` is the `.p8` key's text (PEM, or its base64 body). Each token call signs a fresh ES256 client secret JWT (`iss` team, `sub` client, `aud` issuer, 5 minutes) with it. |
| `authorizationEndpoint` | Optional: authorize-url skips discovery. |
| `tokenEndpoint`, `jwksUri` | Optional, together: exchange-code and refresh skip discovery (`issuer` is still the expected `iss`). |

```bash
blokctl connection add oidc --name google --field preset=google --field clientId=<id> --field clientSecret=<secret>
blokctl connection add oidc --name microsoft --field preset=microsoft --field tenant=<tenant id> --field clientId=<id> --field clientSecret=<secret>
blokctl connection add oidc --name apple --field preset=apple --field clientId=<services id> --field teamId=<team> --field keyId=<key id> --field privateKey="$(cat AuthKey_<key id>.p8)"
```

Discovery documents and JWKS are cached in the worker's memory for 5 minutes; an id_token whose `kid` is not in the
cached JWKS reloads it once (a rotated key).

## Use it

```json
{
  "name": "login",
  "node": "oidc/authorize-url@1",
  "inputs": { "redirectUri": "${env.BLOK_PUBLIC_URL}/auth/oidc/callback", "state": "${state.value}", "nonce": "${nonce.value}" },
  "connect": { "oidc": "google" }
}
```

```json
{
  "name": "profile",
  "node": "oidc/exchange-code@1",
  "inputs": { "code": "${request.query.code}", "redirectUri": "${env.BLOK_PUBLIC_URL}/auth/oidc/callback", "codeVerifier": "${flow.codeVerifier}", "nonce": "${flow.nonce}" },
  "connect": { "oidc": "google" }
}
```

```json
{
  "name": "renew",
  "node": "oidc/refresh@1",
  "inputs": { "refreshToken": "${account.refreshToken}" },
  "connect": { "oidc": "google" }
}
```

The callback compares `request.query.state` with the one it kept before calling exchange-code (CSRF); the node does
not see the session. Apple posts the callback (`response_mode=form_post`, the default here when name or email is
asked): read `code` and `state` from `request.body`, and the user's name from Apple's `user` field, which comes only
on the first sign-in (Apple's id_token has no name). Google gives a refresh token only with
`extraParams: {"access_type": "offline"}` (and `prompt: "consent"` to get it again).

`examples/oidc-sign-in.json` (ejected as `workflows/v1/oidc-sign-in/oidc-sign-in.json`) starts a sign-in: it makes
state and nonce with `crypto/random@1`, keeps them and the verifier in an HttpOnly cookie and sends the browser on.

## Errors

| code | when |
|---|---|
| `invalid_input` | a relative `redirectUri`, an empty `code`, a verifier RFC 7636 refuses; the token endpoint's `invalid_request`, `invalid_scope`, `unsupported_grant_type` |
| `unauthorized` | `invalid_client`: a wrong client secret, or Apple refusing the signed client secret (wrong key, team or key id) |
| `forbidden` | `unauthorized_client`, `access_denied`: the client may not use this grant |
| `provider_rejected` | `invalid_grant` (a code that is wrong, expired, already used, or whose PKCE verifier does not match; a revoked refresh token); an id_token whose **claims** are wrong: `iss` not the issuer, `aud` without the clientId, `azp` another client, expired, another `nonce`, no `sub`; no id_token at all (no `openid` scope) |
| `invalid_signature` | an id_token whose **signature** does not hold: not a JWS, `alg` other than RS256/ES256 (`none`, HS256 are refused), a `kid` the issuer's JWKS does not have, a key of the wrong type, or a signature that does not match |
| `rate_limited` | 429 from discovery, JWKS or the token endpoint |
| `upstream_unavailable` | 5xx, connection refused, a dropped connection. Discovery and the JWKS are read before the code is sent, so an outage there leaves the code unused. |
| `timeout` | the token endpoint did not answer in 10 s: the code (or a rotating refresh token) may have been used, so it is not retried; sign in again |

The split between `invalid_signature` and `provider_rejected`: a bad signature means the token did not come from the
issuer (forged or tampered: log it as an attack), while bad claims come from a real issuer but are not for this
sign-in (another app's token, a replay, an old token). Neither signs the user in.

A connection that cannot work (no `clientId`, neither `issuer` nor `preset`, part of Apple's three fields, a
`privateKey` that is not a PKCS#8 key, a discovery document that is not JSON, 404s or names another issuer) is a plain
error with no code: an app's mistake, answered 500, never retried. No message carries the client secret or the key.

## Fake and tests

`fake/server.ts` is an OpenID provider on `kit/fake-http.ts`: discovery, a JWKS with an RSA and a P-256 key, and a
token endpoint (authorization code with PKCE, refresh with rotation, `invalid_grant`, `invalid_client`, Apple's
client secret JWT checked with the team's public key). Every key is made with `generateKeyPairSync` when it starts:
no key is written in this repository. Each test takes its own issuer (`${url}/<tenant>`) so the module's cache does
not leak between tests; `ms-common` answers Microsoft's `{tenantid}` discovery.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints an issuer, a clientId and a clientSecret
```

## Changelog

- 0.1.0: `oidc/authorize-url@1`, `oidc/exchange-code@1`, `oidc/refresh@1`; presets google, microsoft, apple.
