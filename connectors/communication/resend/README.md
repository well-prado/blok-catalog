# resend

Sends transactional email through the Resend API.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `resend/send-email@1` | `POST /emails`: `{from, to, subject, html?, text?, replyTo?}` → `{id}`; `to` is one address or up to 50 | `resend_refused` (4xx: invalid or missing key, an unverified sender domain, a bad field, the same step key with another email), `resend_rate_limited` (429), `resend_unreachable` (no answer, a dropped connection, a 5xx) | `resend.send` |

## Connection

`resend`, provider `resend`:

- `apiKey`: an API key with sending access. It travels only in the `Authorization` header and never appears in an
  error.
- `apiBase` (optional): another base URL, or the fake. Default `https://api.resend.com`.

```bash
blokctl connection add resend --name resend --field apiKey=<api key>
```

## Sending twice

The node sends `ctx.stepKey` (`<runId>:<step path>`, the same on every retry and replay of the step) as Resend's
`Idempotency-Key`. A replayed step, or a retry after `resend_unreachable`, gets the first send's `id` back and Resend
sends no second email. Resend keeps a key 24 hours. Outside a run (`stepKey` null) the header is left out.

## Use it

`examples/resend-send-email.json` is ejected as `workflows/v1/resend-send-email/resend-send-email.json`: `POST
/resend/send` for a signed-in caller, rate limited, every error code given a status. It passes `blokctl check`.

## Fake and tests

`fake/server.ts` is Resend's `POST /emails` on `kit/fake-http.ts`, with its error shape `{statusCode, name,
message}`: no key answers 401, a wrong key 403 `invalid_api_key`, a missing field or a `from` without `@` 422.
Idempotency works as Resend documents it: the same key and body answer the first id and send nothing; another body
answers 409 `invalid_idempotent_request`. A test scripts 429, 5xx or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key, to bind as apiBase and apiKey
```
