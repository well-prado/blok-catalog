# login-with-code

Passwordless sign-in: the user types an e-mail, gets a 6-digit code, types it back and is signed in. The session is
an `@blok/auth` session: the user lives in the block's user table, the access token is the one `blokctl serve`
checks, and the block's `POST /auth/refresh` and `GET /auth/me` work with it. No node code: the core's
`otp/code@1`, `crypto/hmac-verify@1`, `limit/check@1`, `once/claim@1`, `jwt/sign@1`, `crypto/random@1`,
`crypto/hash@1`, `validate/email@1`, `time/*`, `id/uuid@1`, `db/*` and `render/template@1`, the resend connector and
the `@blok/auth` block.

| Workflow | What it does |
|---|---|
| `POST /auth/code` | `{email}`: at most 3 codes per e-mail and 20 per IP in 10 minutes (429 `too_many_requests`); makes a code with `otp/code@1`, keeps only its keyed hash for 10 minutes (an older code of that e-mail stops working) and e-mails it with `resend/send-email@1`; 202 `{status: "sent", expiresAt}` for any valid e-mail |
| `POST /auth/code/verify` | `{email, code}`: at most 5 attempts per e-mail in 15 minutes (429 `too_many_attempts`); checks the code with `crypto/hmac-verify@1` (401 `invalid_code` for a wrong, expired, superseded or used code), spends it with `once/claim@1`, finds or makes the user and answers `{userId, token, expiresIn: 900, refreshToken}`, the shape `POST /auth/login` answers |
| `POST /auth/refresh`, `GET /auth/me`, `POST /auth/login` | From `@blok/auth`, unchanged |

How the code is kept safe:

- The code is never stored. `otp/code@1` answers the code and an HMAC-SHA256 of `"<email>:<code>"` under the `otp`
  connection's secret; only that hash goes in `login_codes`. A leaked table does not give codes, and a code is bound
  to its e-mail: the same digits for another e-mail do not verify.
- A code works once: `once/claim@1` claims its id before the session is made (of two requests racing with the right
  code, one gets the session), and the row is marked spent in the same transaction that makes the user and the
  refresh token. A newer code spends the older ones; after 10 minutes none works.
- 5 attempts per e-mail in 15 minutes leave a guesser 5 in a million chances per window; sends are capped so nobody
  floods an inbox. The answer to `POST /auth/code` is the same for any e-mail, so it does not tell who has an
  account; a wrong code, an expired one and "no code" are the same 401.
- The e-mail is sent in the request: putting the code in a queue job would store it. Resend gets the step key as its
  idempotency key, so a run retried after a Resend outage (`serve --workers`) sends one e-mail.
- Add `"code"` to `blok.json` `"redact"` (the setup says so): the code then never shows in logs or the Studio.

```bash
blokctl add recipe login-with-code      # also adds the resend connector and @blok/auth
blokctl connection add secret --name otp --field secret=$(openssl rand -base64 48)
blokctl connection add resend --name resend --field apiKey=<re_...>
export BLOK_JWT_SECRET=$(openssl rand -base64 48)
blokctl connection add jwt --name jwt --field secret=$BLOK_JWT_SECRET    # dev only: serve binds jwt itself
BLOK_PUBLIC_LOGIN_FROM='App <login@example.com>' blokctl dev --workers
```

## How the session is made, and why not by an @blok/auth node

`@blok/auth` 2.4 (`blokctl add block @blok/auth --db sql`) has three nodes: `auth/verify-credentials@1` (an e-mail
and a password), `auth/refresh@1` (a refresh token) and `auth/profile@1`. None of them issues a session for a user
the app has already verified some other way, which is what a code is. So this recipe makes the same session itself,
with core nodes, in the block's own format:

- the user is a row of `blok_auth_users` (made with `password_hash` `passwordless`, which no password matches, so
  `/auth/login` refuses it; a user who already had a password keeps it and may use either);
- the access token is `jwt/sign@1`, HS256 by the `jwt` connection: `blokctl serve` binds that connection to
  `BLOK_JWT_SECRET` (as it does for the block's own nodes), with `sub` the user id, `email`, `iat` and an `exp` 15
  minutes on, the claims `auth/verify-credentials@1` writes. `serve` checks it like the block's tokens (a token
  without a `kid` is checked against the current and the previous secrets, so rotating `BLOK_JWT_SECRET` keeps
  working);
- the refresh token is `crypto/random@1` (`rt_` + 32 random bytes), stored as its SHA-256 in
  `blok_auth_refresh_tokens` with a 30-day session, so the block's `POST /auth/refresh` renews it, one use per token.

The migration makes the block's two tables with `CREATE TABLE IF NOT EXISTS`, the same columns as the block, so the
recipe works before the block's nodes ever ran, in either order. When `@blok/auth` gains a node that issues a
session for a verified subject, the `newId`/`family`/`refresh`/`refreshHash` steps, the `user` and `stored` writes
and `session` become that one step.

If `BLOK_JWT_ISSUER` or `BLOK_JWT_AUDIENCE` is set, `serve` refuses tokens without them: give the `session` step the
same `issuer` and `audience`.

Things to change:

- **The e-mail.** `templates/login-code.html` (`{{code}}`), and the `mail` step's subject and text. Another provider:
  any `email/send@1` node (`sendgrid/send-email@1`, `postmark/send-email@1`, `ses/send-email@1`, ...).
- **Limits and lifetime.** The `limit/check@1` steps (`limit`, `windowMs`), the `expires` step's `minutes`, and
  `digits` on `otp/code@1` (with the `code` pattern in the verify route's body).
- **A page app.** Set the session cookie next to the result of the verify route:
  `"response": { "cookies": { "blok_session": { "value": "${session.token}", "maxAge": 900 } } }`.

Tested by `tests/login-with-code.test.ts` against Resend's fake, with `BLOK_JWT_SECRET` set so `blokctl dev` checks
real tokens as `serve` does: the code e-mailed and only its hash kept, the sign-in (the token's claims, `/auth/me`
and `/auth/refresh` of the block taking the session, the same user the next time, `/auth/login` refusing a password),
a code used twice, a wrong code, a code for another e-mail, a superseded and an expired code, the attempts cap, the
sends cap, malformed input, and a Resend outage retried into exactly one e-mail.
