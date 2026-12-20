# github-oauth

Sign users in with GitHub: an OAuth App, or a GitHub App's user authorization, on github.com or GitHub Enterprise
Server. Named `github-oauth` so it does not collide with the `github` connector (the REST API with an app's own
token).

| Node | Implements | What it does |
|---|---|---|
| `github-oauth/authorize-url@1` | `identity/authorize-url@1` | The sign-in URL, made without a request: `{redirectUri, state, codeVerifier?, scopes?, login?, allowSignup?, prompt?}` → `{url, codeVerifier, codeChallenge}` (PKCE S256; default scopes `read:user user:email`). With no `codeVerifier` it makes one: keep it with `state` (server side). |
| `github-oauth/exchange-code@1` | `identity/exchange-code@1` | The callback: `{code, redirectUri, codeVerifier?}` → `{subject, login, email?, emailVerified, name?, picture?, scopes, tokens: {accessToken, refreshToken?, expiresIn?}}` |

exchange-code trades the code at `<webBase>/login/oauth/access_token` (`Accept: application/json`), then reads
`/user` and `/user/emails` with the new token. `subject` is GitHub's numeric user id (as a string), stable when the
user renames their `login`: link accounts by it. `email` is the primary verified address (else the first verified
one, `emailVerified: true`); when `/user/emails` is not readable (no `user:email` scope, or a GitHub App without the
e-mail permission) it is the profile's public e-mail with `emailVerified: false`, and absent when there is none.

## Connection

`github-oauth`, provider `github-oauth`:

- `clientId`: the OAuth App's (or GitHub App's) client id.
- `clientSecret` (secret): needed by exchange-code; never in an error message.
- `apiBase` (optional): default `https://api.github.com`; GitHub Enterprise Server `https://<host>/api/v3`; or the fake.
- `webBase` (optional): default `https://github.com`; Enterprise Server `https://<host>`; or the fake.

```bash
blokctl connection add github-oauth --name github-oauth --field clientId=<client id> --field clientSecret=<client secret>
```

## Use it

```json
{
  "name": "login",
  "node": "github-oauth/authorize-url@1",
  "inputs": { "redirectUri": "${env.BLOK_PUBLIC_URL}/auth/github/callback", "state": "${state.value}" },
  "connect": { "github-oauth": "github-oauth" }
}
```

```json
{
  "name": "profile",
  "node": "github-oauth/exchange-code@1",
  "inputs": { "code": "${request.query.code}", "redirectUri": "${env.BLOK_PUBLIC_URL}/auth/github/callback", "codeVerifier": "${flow.codeVerifier}" },
  "connect": { "github-oauth": "github-oauth" }
}
```

The callback compares `request.query.state` with the one it kept before calling exchange-code (CSRF).
`examples/github-sign-in.json` (ejected as `workflows/v1/github-sign-in/github-sign-in.json`) starts a sign-in.

## Errors

GitHub answers a refused code with HTTP 200 and an `error` field; the node reads it:

| code | when |
|---|---|
| `invalid_input` | a relative `redirectUri`, an empty `code`, a verifier RFC 7636 refuses; `redirect_uri_mismatch` |
| `unauthorized` | `incorrect_client_credentials`; `/user` answering 401 |
| `forbidden` | `application_suspended`, `access_denied`; `/user` answering 403 |
| `provider_rejected` | `bad_verification_code` (a code that is wrong, expired, used, or whose PKCE verifier does not match), `unverified_user_email` |
| `rate_limited` | 429, or 403 with `x-ratelimit-remaining: 0` |
| `upstream_unavailable` | 5xx, connection refused, a dropped connection |
| `timeout` | the token exchange did not answer in 10 s: the code may have been used, so it is not retried; sign in again |

A code works once: an error from `/user` or `/user/emails` comes after it was used, so a retry of the step answers
`provider_rejected`; the user signs in again. No connection fields (`clientId`, or `clientSecret` for
exchange-code) is a plain error with no code: the app's mistake.

## Fake and tests

`fake/server.ts` is GitHub's OAuth web flow on `kit/fake-http.ts`: `login/oauth/access_token` with PKCE (its
errors as HTTP 200 with `error`), `/user` and `/user/emails`; a grant can answer an e-mail list, a 403/404 for
`/user/emails`, or expiring GitHub App tokens.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: set webBase and apiBase to the URL it prints
```

## Changelog

- 0.1.0: `github-oauth/authorize-url@1`, `github-oauth/exchange-code@1`.
