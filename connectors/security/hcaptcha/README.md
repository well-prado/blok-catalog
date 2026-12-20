# hcaptcha

Checks hCaptcha tokens from forms with siteverify, with the Enterprise risk score when the account has it. Implements
the `captcha/verify@1` interface, so a workflow can swap it for `turnstile/verify@1` or `recaptcha/verify@1`.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `hcaptcha/verify@1` | `POST /siteverify`: `{token, remoteIp?, sitekey?, maxScore?, hostname?}` → `{ok, provider: "hcaptcha", score?, hostname?, challengeTs?, reasons}` | `unauthorized` (wrong or missing secret, `sitekey-secret-mismatch`), `invalid_input` (`bad-request`, a `maxScore` outside 0..1), `rate_limited` (429), `upstream_unavailable` (5xx, connection refused), `timeout` (no answer in time, or a lost answer: the token may be spent) | none |

A refused token is an answer, not an error: `ok: false` with hCaptcha's `error-codes` in `reasons`
(`invalid-input-response`, `invalid-or-already-seen-response`, `expired-input-response`, ...). So is:

- `score-above-threshold`: `maxScore` is set and the Enterprise risk score is higher. hCaptcha's score grows with the
  risk (0.0 low, 1.0 high), the other way from reCAPTCHA's, hence `maxScore` and not `minScore`. An answer without a
  score (a non-Enterprise account) is not checked.
- `hostname-mismatch`: `hostname` is set and the token was solved on another site.

hCaptcha has no action: the interface's `action` is not taken. An empty token answers `ok: false` with
`missing-input-response` without a call.

```json
{
  "name": "captcha",
  "node": "hcaptcha/verify@1",
  "inputs": { "token": "${request.body.captchaToken}", "remoteIp": "${request.ip}", "sitekey": "${env.BLOK_PUBLIC_HCAPTCHA_SITEKEY}" },
  "connect": { "hcaptcha": "hcaptcha" }
}
```

## Connection

`hcaptcha`, provider `hcaptcha`:

- `secret`: the account's secret key. It travels only in the request body and never appears in an error.
- `apiBase` (optional): default `https://api.hcaptcha.com`; the fake in tests.

```bash
blokctl connection add hcaptcha --name hcaptcha --field secret=<secret key>
```

## Retries

An hCaptcha token is good for one siteverify call, and siteverify takes no idempotency key. So `timeout` (the call may
have spent the token) is not retryable; `rate_limited` and `upstream_unavailable` (nothing was decided) are. A connection lost after the request left is a `timeout` too.

## Use it

`examples/contact-captcha.json` is ejected as `workflows/v1/contact-captcha/contact-captcha.json`: `POST
/contact/captcha` checks the form's `captchaToken` for the site key in `BLOK_PUBLIC_HCAPTCHA_SITEKEY`.

## Fake and tests

`fake/server.ts` is siteverify on `kit/fake-http.ts`, with hCaptcha's published test secret and site key: the test
token passes, `risky-token` passes with a risk score of 0.8, `used-token` answers `invalid-or-already-seen-response`,
any other token `invalid-input-response`, a wrong secret `invalid-input-secret`, another sitekey
`sitekey-secret-mismatch`. A test scripts 429, 5xx, `bad-request` or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and secret, to bind as apiBase and secret
```

## Changelog

- 0.1.0: `hcaptcha/verify@1`.
