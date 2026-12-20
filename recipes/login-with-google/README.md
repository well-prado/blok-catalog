# login-with-google

"Sign in with Google" for a BLOK app, by the OpenID Connect authorization code flow with PKCE, ending in the same
`@blok/auth` session as a password or a code sign-in: the user lives in the block's user table, the access token is
the one `blokctl serve` checks, and the refresh token renews through the block. Any OpenID provider works the same
way (Microsoft, Apple, Keycloak, Auth0...): it is the oidc connector with another connection. No node code: the
oidc connector (`oidc/authorize-url@1`, `oidc/exchange-code@1`), the core's `once/claim@1`, `jwt/sign@1`,
`crypto/random@1`, `crypto/hash@1`, `time/*`, `id/uuid@1`, `data/map@1` and `db/*`, and the `@blok/auth` block.

| Workflow | What it does |
|---|---|
| `GET /auth/google` | Makes a state and a nonce, the provider's URL with a PKCE challenge, keeps state, nonce and verifier in `oidc_flows` for 10 minutes, puts the state in an HttpOnly cookie and sends the browser to Google |
| `GET /auth/google/callback` | `?code&state`: the state must match this browser's cookie and be one this app made, unexpired and unused (`once/claim@1`; 400 `invalid_state`), the code is exchanged with the kept verifier and the id_token checked (signature, issuer, audience, expiry, nonce; 401 when it does not hold); an unverified e-mail is 403 `email_not_verified`; the user is found or made, and the browser goes to `/` with the session in cookies: `blok_session` (the 15-minute access token) and `blok_refresh` (the 30-day refresh token) |
| `POST /auth/session/refresh` | Spends the `blok_refresh` cookie with `@blok/auth`'s `auth/refresh@1` and sets both cookies again; 401 for a spent or expired one, 400 without the cookie |
| `POST /auth/refresh`, `GET /auth/me`, `POST /auth/login` | From `@blok/auth`, unchanged; `/auth/me` takes the `blok_session` cookie or the token as a bearer |

Who the user is:

- A provider account is `(issuer, subject)`, kept in `user_identities`: the same Google account is the same user
  every time, even after it changes its e-mail.
- The first time, an account is linked to the `@blok/auth` user who already has its e-mail (one who signed up with a
  password, or with `login-with-code`): that is safe only because the e-mail is verified, which the callback
  requires. Otherwise a new user is made, with `password_hash` `passwordless`, which no password matches.

How the sign-in is protected:

- **CSRF and login CSRF.** The state is random, kept server side, works once and only in the browser that started
  the sign-in (the `oidc_state` cookie, `SameSite=Lax` so the redirect back from Google carries it).
- **Code interception.** PKCE S256: the verifier never leaves the server, only its challenge goes in the URL.
- **Token replay.** The nonce is checked in the id_token, and the id_token's signature against Google's keys.

```bash
blokctl add recipe login-with-google    # also adds the oidc connector and @blok/auth
blokctl connection add oidc --name google --field preset=google --field clientId=<id> --field clientSecret=<secret>
export BLOK_JWT_SECRET=$(openssl rand -base64 48)
blokctl connection add jwt --name jwt --field secret=$BLOK_JWT_SECRET    # dev only: serve binds jwt itself
BLOK_PUBLIC_URL=http://localhost:3000 blokctl dev --workers --port 3000
```

In the Google Cloud console, add `<BLOK_PUBLIC_URL>/auth/google/callback` to the OAuth client's authorized redirect
URIs. A sign-in link is just `<a href="/auth/google">Entrar com Google</a>`.

## How the session is made

The same way `login-with-code` makes it, and for the same reason: `@blok/auth` 2.4 has no node that issues a session
for a user the app verified some other way (`auth/verify-credentials@1` takes a password), so the recipe writes the
block's own format with core nodes: the user in `blok_auth_users`, an HS256 access token from `jwt/sign@1` by the
`jwt` connection (`blokctl serve` binds it to `BLOK_JWT_SECRET`, as it does for the block) with `sub`, `email`, `iat`
and `exp`, and a refresh token stored as its SHA-256 in `blok_auth_refresh_tokens`. The migration makes the block's
tables with `CREATE TABLE IF NOT EXISTS` and the same columns, so either order works.

The plan for this recipe asked for `@blok/auth` 2 with social sign-in (BLOK-81), which does not exist yet. When it
does, this recipe moves to it: its sign-in nodes replace `oidc_flows`, `user_identities` and the session steps, and
the routes keep their paths.

## Things to change

- **Another provider.** Bind another oidc connection as `google` (`preset=microsoft --field tenant=<id>`,
  `preset=apple ...`, or `issuer=https://<your Keycloak realm>`), or add one and change the two steps' `connect`.
  Apple posts the callback (`response_mode=form_post`): its callback route is a `POST` reading `request.body`, and
  its `oidc_state` cookie needs `"sameSite": "None"`.
- **Where the browser lands.** The callback's `"redirect": "/"`.
- **API clients.** For a mobile app, answer `"result": {"userId", "token", "expiresIn", "refreshToken"}` from the
  callback instead of cookies, as `POST /auth/code/verify` of `login-with-code` does, and use `/auth/refresh`.
- **Google Workspace only.** Add `"extraParams": {"hd": "example.com"}` to the start step and refuse other domains
  after `profile` (the e-mail's domain, from `validate/email@1`).

## Known limits

- **A provider outage during the callback.** The callback writes the database, so its run is durable: a token
  endpoint outage (5xx, 429) is retried in the background (`serve --workers`), as for every durable route, and the
  browser gets 202 `{"status": "retrying"}` without the cookies. The sign-in completes (the user and the link are
  made) but the browser was not told; the user clicks "Sign in with Google" again. BLOK has no way yet for a route
  to fail at once instead of retrying.
- **The state cookie is read into a step (`browser`).** A durable run that is retried reads `request.cookies` as
  `[REDACTED]` (BLOK keeps the run's input redacted), so the callback copies the cookie into the `browser` step,
  whose output the journal replays, and compares that; comparing `${request.cookies.oidc_state}` directly would
  refuse every retried sign-in.

Tested by `tests/login-with-google.test.ts` against the oidc connector's fake provider: the URL (client, redirect,
scopes, PKCE S256, the state in an HttpOnly cookie and the verifier kept server side), a new user signed in (the
token's claims, `/auth/me` by bearer and by cookie, the refresh cookie renewed once), the same account with another
e-mail, an account linked to the user who already has its e-mail, a code and state replayed, a callback without the
state cookie or with another, an unknown state, an unverified e-mail, an id_token for another nonce or signed by
another key, and a token endpoint outage retried in the background.
