# signup-with-team

Sign-up for a multi-tenant app: the user and their first team are created in one transaction, so a failure keeps
neither. Login and token refresh come from `@blok/auth`, team creation from `@blok/teams`.

| Route | What it does |
|---|---|
| `POST /signup` | `{email, password, team}`: creates the user and the team (the user is its owner) and answers 201 with a session (`token`, `refreshToken`) and the team; 409 when the email already signed up, 400 for a blank team name |
| `GET /me/teams` | The caller's teams with their role in each |
| `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me` | From `@blok/auth` |

```bash
blokctl add recipe signup-with-team     # also adds @blok/auth and @blok/teams
blokctl dev
curl -X POST localhost:3000/signup -H 'content-type: application/json' -d '{"email":"ana@example.com","password":"correct horse","team":"Acme"}'
```

In production `blokctl serve` signs tokens with `BLOK_JWT_SECRET`. The tables come from the migrations the blocks
eject (`@blok/auth` 3 and `@blok/teams`, ADR 0042: `migrations/NNNN_blok_auth*.sql` and `NNNN_blok_teams.sql`), so
`GET /me/teams` works before the first sign-up; the recipe has no migration of its own.

The user is made by `@blok/auth`'s `auth/verify-credentials@1` with `allowSignup: true` (a scrypt hash of the
password), which opens the same session `auth/issue-session@1` opens. A new user has no TOTP, so `totp_required` and
`invalid_totp` (mapped to 401) only reach a sign-up that raced another for the same e-mail.

Tested by `tests/signup-with-team.test.ts`: sign-up then login, a second sign-up of the same email, and a team that
cannot be created leaving no user behind.

## Changelog

- **1.1.0** — for `@blok/auth` 3 and `@blok/teams` with their own migrations: the recipe's
  `auth_and_teams.sql` is gone (the blocks eject `blok_auth_users`, `blok_teams` and `blok_team_members`), and the
  sign-up maps the block's `totp_required` and `invalid_totp` to 401.
  **An app that ejected 1.0.0:** `blokctl upgrade block @blok/auth` and `@blok/teams` (their migrations are
  `IF NOT EXISTS`, so every row stays), add `"totp_required": 401, "invalid_totp": 401` to the errors of
  `workflows/v1/onboarding/signup/signup.json`, and leave the applied `NNNN_auth_and_teams.sql` as it is (never
  delete or edit an applied migration).
