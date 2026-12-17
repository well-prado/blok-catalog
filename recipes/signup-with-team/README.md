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

In production `blokctl serve` signs tokens with `BLOK_JWT_SECRET`. `migrations/NNNN_auth_and_teams.sql` creates the
blocks' tables up front so `GET /me/teams` works before the first sign-up; keep it in step with the blocks.

Tested by `tests/signup-with-team.test.ts`: sign-up then login, a second sign-up of the same email, and a team that
cannot be created leaving no user behind.
