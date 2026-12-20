# turnstile

Checks Cloudflare Turnstile captcha tokens from forms with Siteverify. Implements the `captcha/verify@1` interface, so
a workflow can swap it for `recaptcha/verify@1` or `hcaptcha/verify@1`.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `turnstile/verify@1` | `POST /turnstile/v0/siteverify`: `{token, remoteIp?, action?, hostname?}` → `{ok, provider: "turnstile", action?, hostname?, challengeTs?, reasons}` | `unauthorized` (wrong or missing secret), `invalid_input` (`bad-request`), `rate_limited` (429), `upstream_unavailable` (5xx, `internal-error`, no connection), `timeout` | none |

A refused token is an answer, not an error: `ok: false` with Turnstile's `error-codes` in `reasons`
(`invalid-input-response`, `timeout-or-duplicate`, ...), plus `action-mismatch` when `action` is given and the token
was made for another one, and `hostname-mismatch` when `hostname` is given and the token was solved on another site.
An empty token answers `ok: false` with `missing-input-response` without a call.

```json
{
  "name": "captcha",
  "node": "turnstile/verify@1",
  "inputs": { "token": "${request.body.captchaToken}", "remoteIp": "${request.ip}", "action": "signup" },
  "connect": { "turnstile": "turnstile" }
}
```

Then branch on `${captcha.ok}`.

## Connection

`turnstile`, provider `turnstile`:

- `secret`: the widget's secret key. It travels only in the request body and never appears in an error.
- `apiBase` (optional): default `https://challenges.cloudflare.com`; the fake in tests.

```bash
blokctl connection add turnstile --name turnstile --field secret=<secret key>
```

## Retries

A Turnstile token is good for one Siteverify call. The node sends `ctx.stepKey`, turned into a UUID, as Siteverify's
`idempotency_key`: a retried step (after a `timeout`, say) gets the verdict of the first call for the same token, not
`timeout-or-duplicate`. That is why `timeout` is retryable here.

## Use it

`examples/signup-captcha.json` is ejected as `workflows/v1/signup-captcha/signup-captcha.json`: `POST /signup` checks
the token the form posts as `captchaToken` (the widget's `cf-turnstile-response`) for the action `signup` and answers whether the visitor passed.

## Fake and tests

`fake/server.ts` is Siteverify on `kit/fake-http.ts`: `pass-token` passes once (action `signup`, hostname
`example.com`) and is spent after, `used-token` answers `timeout-or-duplicate`, any other token
`invalid-input-response`, a wrong secret `invalid-input-secret`; an `idempotency_key` seen before with the same token
answers its first verdict. A test scripts 429, 5xx, `bad-request`, `internal-error` or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and secret, to bind as apiBase and secret
```

## Changelog

- 0.1.0: `turnstile/verify@1`.
