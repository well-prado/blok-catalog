# clerk

Use [Clerk](https://clerk.com/docs/references/backend/overview) sign-in from a BLOK app: check the session token the
Clerk frontend sends (the `__session` cookie, or `Authorization: Bearer <token>` from `getToken()`), and read the user
from the Backend API. The sign-in screens stay Clerk's; the app's routes trust a request only after
`clerk/verify-session@1`.

| Node | What it does | Effects |
|---|---|---|
| `clerk/verify-session@1` | `{sessionToken, authorizedParties?, clockSkewSeconds?}` → `{userId, sessionId?, orgId?, orgRole?, orgSlug?, issuer?, azp?, issuedAt?, expiresAt, claims}` | none |
| `clerk/get-user@1` | `GET /v1/users/{userId}` → `{id, username?, firstName?, lastName?, imageUrl?, primaryEmail?, primaryPhone?, emails, phones, banned, locked, createdAt?, lastSignInAt?, publicMetadata, privateMetadata, unsafeMetadata}` | none |

## verify-session

- The signature is RS256 against the instance's JWKS, fetched from the Backend API (`GET /v1/jwks` with the secret
  key) and cached for an hour per connection. A `kid` the cache does not know fetches the JWKS again (Clerk rotated
  its key), at most once a minute per connection, so random `kid`s cannot make the node hammer Clerk.
- `exp` and `nbf` are checked with `clockSkewSeconds` of leeway (default 5; Clerk's session tokens live 60 s).
- `iss` is checked when the connection has `publishableKey` (it encodes the instance's Frontend API host).
- `azp` is checked when `authorizedParties` is given: list your app's origins, as Clerk recommends, so a token minted
  for another site is refused.
- The active organization comes from session token v2 (`o.id`, `o.rol`, `o.slg`) or v1 (`org_id`, `org_role`,
  `org_slug`). Custom session claims are in `claims`.
- A leading `Bearer ` is dropped, so `${request.headers.authorization}` can go straight in.

Errors: `invalid_input` (an empty token; a `publishableKey` that is not `pk_test_`/`pk_live_`),
`invalid_signature` (not a JWT, not RS256, an unknown `kid`, a signature that does not match), `provider_rejected`
(expired, not yet valid, another instance's `iss`, an `azp` outside `authorizedParties`, no `sub`), and for the JWKS
fetch `unauthorized`, `forbidden`, `rate_limited`, `upstream_unavailable`, `timeout`.

## get-user

Clerk's user in camelCase: every e-mail and phone with `verified`, `primaryEmail` and `primaryPhone` picked out,
`createdAt` and `lastSignInAt` in Unix milliseconds. `privateMetadata` is backend-only data: do not send it to the
browser. Errors: `invalid_input` (an id with `/`, `?` or `#`; a 4xx Clerk refuses), `unauthorized` (401: a wrong
secret key, or none), `forbidden` (403), `not_found` (404: no such user), `rate_limited` (429), `upstream_unavailable`
(5xx, a dropped connection), `timeout` (10 s).

Both nodes only read, so `rate_limited`, `upstream_unavailable` and `timeout` are retryable. Error messages are Clerk's
own (`code: long_message`) and never carry the secret key.

## Connection

`clerk`, provider `clerk`:

- `secretKey`: the instance's secret key (`sk_test_...` / `sk_live_...`; secret), sent as `Authorization: Bearer`.
- `publishableKey`: optional; enables the `iss` check.
- `apiBase`: optional, default `https://api.clerk.com` (the tests point it at the fake).

```bash
blokctl connection add clerk --name clerk --field secretKey=<sk_live_...> --field publishableKey=<pk_live_...>
```

## Use it

`examples/clerk-me.json` is ejected as `workflows/v1/clerk-me/clerk-me.json`: `GET /me` checks the bearer session token
and answers the user, with a 401 for a bad token.

## Fake and tests

`fake/server.ts` is Clerk's Backend API on `kit/fake-http.ts`: `GET /v1/jwks` with a fresh RSA key, `GET /v1/users/{id}`,
Clerk's `{errors: [...]}` bodies, and `signSession` signing tokens the way Clerk does (also with a foreign key, or after
`rotate`). A test scripts 403, 422, 429, a 5xx or a dropped connection; `timeout` is tested with a fetch that throws a
`TimeoutError`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, the keys and a session token
```

## Example step

From `examples/clerk-me.json`:

```json
{
  "name": "session",
  "node": "clerk/verify-session@1",
  "inputs": {
    "sessionToken": "${request.headers.authorization}",
    "authorizedParties": ["https://app.example.com"]
  },
  "connect": { "clerk": "clerk" }
}
```

## Changelog

- 0.1.0 (2026-12-21): first version, with `clerk/verify-session@1` and `clerk/get-user@1` (Plane CLOUD-181).
