# recaptcha

Checks Google reCAPTCHA tokens from forms with siteverify: v3 (a score and an action) or v2 (a checkbox or invisible
challenge). Implements the `captcha/verify@1` interface, so a workflow can swap it for `turnstile/verify@1` or
`hcaptcha/verify@1`.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `recaptcha/verify@1` | `POST /recaptcha/api/siteverify`: `{token, remoteIp?, expectedAction?, minScore?, action?, hostname?}` → `{ok, provider: "recaptcha", score?, action?, hostname?, challengeTs?, reasons}` | `unauthorized` (wrong or missing secret), `invalid_input` (`bad-request`, a `minScore` outside 0..1), `rate_limited` (429), `upstream_unavailable` (5xx, connection refused), `timeout` (no answer in time, or a lost answer: the token may be spent) | none |

A refused token is an answer, not an error: `ok: false` with Google's `error-codes` in `reasons`
(`invalid-input-response`, `timeout-or-duplicate`). So is a v3 token Google accepted but the node does not:

- `score-below-threshold`: `minScore` is set and the score is lower (1.0 is very likely a human, 0.0 a bot). The score
  is in the output either way, so a workflow can ask for a second factor instead of refusing.
- `action-mismatch`: `expectedAction` (or the interface's `action`, which means the same; `expectedAction` wins) is
  set and the token was made for another action.
- `hostname-mismatch`: `hostname` is set and the token was solved on another site.

A v2 answer has no score, so `minScore` does not refuse it. An empty token answers `ok: false` with
`missing-input-response` without a call.

```json
{
  "name": "captcha",
  "node": "recaptcha/verify@1",
  "inputs": { "token": "${request.body.captchaToken}", "remoteIp": "${request.ip}", "expectedAction": "login", "minScore": 0.5 },
  "connect": { "recaptcha": "recaptcha" }
}
```

## Connection

`recaptcha`, provider `recaptcha`:

- `secret`: the site's secret key. It travels only in the request body and never appears in an error.
- `apiBase` (optional): default `https://www.google.com`; `https://www.recaptcha.net` where google.com is blocked; the
  fake in tests.

```bash
blokctl connection add recaptcha --name recaptcha --field secret=<secret key>
```

## Retries

A reCAPTCHA token is good for one siteverify call, and siteverify takes no idempotency key. So `timeout` (the call may
have spent the token) is not retryable; `rate_limited` and `upstream_unavailable` (nothing was decided) are. A connection lost after the request left is a `timeout` too.

## Use it

`examples/login-captcha.json` is ejected as `workflows/v1/login-captcha/login-captcha.json`: `POST /login/captcha`
checks the form's `captchaToken` for the action `login` and a score of 0.5 or more.

## Fake and tests

`fake/server.ts` is siteverify on `kit/fake-http.ts`: `human-token` is v3 with score 0.9 and action `login`,
`bot-token` the same with 0.1, `v2-token` passes with no score, `used-token` answers `timeout-or-duplicate`, any other
token `invalid-input-response`, a wrong secret `invalid-input-secret`. A test scripts 429, 5xx, `bad-request` or a
dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and secret, to bind as apiBase and secret
```

## Changelog

- 0.1.0: `recaptcha/verify@1`.
