# login-with-code

Passwordless sign-in: the user types an e-mail, gets a 6-digit code, types it back and is signed in. The session is
an `@blok/auth` session opened by the block's `auth/issue-session@1`: the user lives in the block's user table, the
access token is the one `blokctl serve` checks, and the block's `POST /auth/refresh` and `GET /auth/me` work with it.
No node code: the core's `otp/code@1`, `crypto/hmac-verify@1`, `limit/check@1`, `once/claim@1`, `validate/email@1`,
`time/*`, `id/uuid@1`, `db/*` and `render/template@1`, the resend connector and the `@blok/auth` block (3 or later).

| Workflow | What it does |
|---|---|
| `POST /auth/code` | `{email}`: at most 3 codes per e-mail and 20 per IP in 10 minutes (429 `too_many_requests`); makes a code with `otp/code@1`, keeps only its keyed hash for 10 minutes (an older code of that e-mail stops working) and e-mails it with `resend/send-email@1`; 202 `{status: "sent", expiresAt}` for any valid e-mail |
| `POST /auth/code/verify` | `{email, code, totpCode?}`: at most 5 attempts per e-mail in 15 minutes (429 `too_many_attempts`); checks the code with `crypto/hmac-verify@1` (401 `invalid_code` for a wrong, expired, superseded or used code), then in one transaction spends it with `once/claim@1` and opens the session with `auth/issue-session@1` (finding or making the user) and answers `{userId, token, expiresIn: 900, refreshToken}`, the shape `POST /auth/login` answers; a user with two-factor sign-in on gets 401 `totp_required` without `totpCode` and 401 `invalid_totp` for a wrong one |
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

## How the session is made

`auth/issue-session@1` of `@blok/auth` 3 (ADR 0042) opens the session for a user the workflow has already verified,
here by the code: it finds the user of the e-mail or makes one without a password (`password_hash` `!`, which no
password matches, so `/auth/login` refuses it; a user who already had a password keeps it and may use either),
signs the 15-minute access token with the `jwt` connection (`blokctl serve` binds it to `BLOK_JWT_SECRET`; same
claims and `kid` as `auth/verify-credentials@1`) and writes the 30-day refresh token `POST /auth/refresh` renews.
The block's tables come from the migrations the block ejects (`migrations/NNNN_blok_auth*.sql`); this recipe's
migration makes only `login_codes`.

**Two-factor sign-in.** Once a user confirms TOTP (`blokctl add block @blok/auth --with totp`), every sign-in path
asks for it, this one too: the verify route takes an optional `totpCode` and answers 401 `totp_required` without it
and 401 `invalid_totp` for a wrong or reused one. The code is spent in the same transaction that opens the session,
so a refusal rolls it back: the page asks for the authenticator code and sends the same e-mail code again with it
(still under the 5 attempts per e-mail). A client that knows the user has TOTP can send both at once.

`issuer`/`audience`: the block's `jwt` connection fields (`--field issuer=... --field audience=...`), matching
`BLOK_JWT_ISSUER` and `BLOK_JWT_AUDIENCE` when `serve` has them.

**Routes of the block's own code login.** `@blok/auth --with code` has its own `POST /auth/code` and
`POST /auth/code/verify`; this recipe uses the same paths, so add the block without `code` (as `add recipe` does).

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
a user with TOTP on (`totp_required`, `invalid_totp`, then the same code with the right authenticator code), a code
used twice, a wrong code, a code for another e-mail, a superseded and an expired code, the attempts cap, the
sends cap, malformed input, and a Resend outage retried into exactly one e-mail.

## Changelog

- **1.1.0** — the session comes from `@blok/auth` 3's `auth/issue-session@1` (one step, in the transaction that
  spends the code) instead of `jwt/sign@1`, `crypto/random@1`, `crypto/hash@1` and two writes; `totpCode` for users
  with two-factor sign-in; the migration no longer makes `blok_auth_users` and `blok_auth_refresh_tokens` (the block
  ejects them); new users get `password_hash` `!` instead of `passwordless`.
  **An app that ejected 1.0.0:** `blokctl upgrade block @blok/auth` to 3 (it adds `migrations/NNNN_blok_auth.sql`,
  `IF NOT EXISTS`, so your users and sessions stay), then copy the new `workflows/v1/login-code/verify/verify.json` over yours
  by hand (not `add recipe --force`: it would eject the migration again under a new number, and its `CREATE TABLE
  login_codes` fails on a database that has it) and delete `queries/login-code/user.sql` and `session.sql`. Leave
  the applied `NNNN_login_codes.sql` as it is (never edit an applied migration; its `IF NOT EXISTS` tables are the
  block's). Users made by 1.0.0 keep `password_hash` `passwordless`, which no password matches either.
