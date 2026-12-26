# resend

Sends transactional email through the Resend API.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `resend/send-email@1` | `POST /emails`: `{from, to, subject, html?, text?, replyTo?, cc?, bcc?, attachments?: [{filename, contentBase64, contentType?, contentId?}], headers?}` → `{id, provider: "resend"}`; `to` is one address or up to 50 | `invalid_input` (400/422: a bad field, neither html nor text), `unauthorized` (a missing or invalid key), `forbidden` (a restricted key, an unverified sender domain), `conflict` (409: the same step key with another email), `quota_exceeded` (the daily or monthly quota), `rate_limited` (429), `upstream_unavailable` (a 5xx, a dropped or refused connection), `timeout` (no answer in 10 s) | `resend.send` |
| `resend/get-email@1` | Says what became of an email: delivered, opened, bounced. `{emailId}` → `{emailId, lastEvent, subject, from, to, createdAt, scheduledAt}` | the common codes | none |
| `resend/cancel-email@1` | Cancels an email that was scheduled and has not gone out. `{emailId}` → `{status}` | the common codes | `resend.write` |
| `resend/upsert-contact@1` | Creates a contact, or changes the one with this email. Only what is given changes. `{email, firstName?, lastName?, unsubscribed?, properties?, segmentIds?}` → `{contactId, created}` | the common codes | `resend.write` |
| `resend/remove-contact@1` | Removes a contact. `{email}` → `{deleted}` | the common codes | `resend.delete` |
| `resend/verify-webhook@1` | Checks the svix-signature of a webhook and answers its event: delivered, bounced, complained, opened, received. `{signature, timestamp, id, body}` → `{eventId, type, data}` | the common codes | none |

It implements `email/send@1` (`interfaces/email/send@1.json`), so a workflow written against the interface can use
it. The codes are the catalog's common ones (`STANDARD.md`); `rate_limited`, `upstream_unavailable` and `timeout`
are retryable, because the step key is Resend's idempotency key.

## Example step

```json
{
  "name": "welcome",
  "node": "resend/send-email@1",
  "inputs": {
    "from": "App <hello@example.com>",
    "to": ["${request.body.email}"],
    "subject": "Welcome",
    "html": "<p>Hi ${request.body.name}</p>"
  },
  "connect": { "resend": "resend" }
}
```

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
`Idempotency-Key`. A replayed step, or a retry after `upstream_unavailable` or `timeout`, gets the first send's `id` back and Resend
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

`send-email.test.json` beside the contract holds the cases `blokctl test` runs without network.

## More steps

Connection fields added in this version:

- `webhookSecret`: Optional. The webhook's signing secret, whsec_... (secret), for verify-webhook.

```json
{ "name": "getEmail", "node": "resend/get-email@1", "inputs": { "emailId": "e1" }, "connect": { "resend": "resend" } }
```

```json
{ "name": "cancelEmail", "node": "resend/cancel-email@1", "inputs": { "emailId": "e1" }, "connect": { "resend": "resend" } }
```

```json
{ "name": "upsertContact", "node": "resend/upsert-contact@1", "inputs": { "email": "ana@example.com", "firstName": "Ana" }, "connect": { "resend": "resend" } }
```

```json
{ "name": "removeContact", "node": "resend/remove-contact@1", "inputs": { "email": "ana@example.com" }, "connect": { "resend": "resend" } }
```

```json
{ "name": "verifyWebhook", "node": "resend/verify-webhook@1", "inputs": { "signature": "${request.headers.svix-signature}", "timestamp": "${request.headers.svix-timestamp}", "id": "${request.headers.svix-id}", "body": "${request.rawBody}" }, "connect": { "resend": "resend" } }
```

## Changelog

- 0.4.1 (Plane CAT-104): a wrong key is `unauthorized`, not `invalid_input` (the service answers it with a 400).
- 0.4.0: `resend/send-email@1` takes `attachments` (one with `contentId` shows inside the html) and `headers` (CAT-92).
- 0.3.0: `resend/get-email@1`, `resend/cancel-email@1`, `resend/upsert-contact@1`, `resend/remove-contact@1` and `resend/verify-webhook@1`.
- 0.2.0: catalog standard v1. Implements `email/send@1` (the output adds `provider`; `cc` and `bcc` are new optional
  inputs). Errors are the common codes: `resend_refused` became `invalid_input`/`unauthorized`/`forbidden`/`conflict`/
  `quota_exceeded` by Resend's status and error name, `resend_rate_limited` became `rate_limited`, `resend_unreachable`
  became `upstream_unavailable`, and no answer in time is `timeout` (retryable: the step key is the idempotency key).
  An email with neither html nor text is refused before sending. `send-email.test.json`.
- 0.1.0: `resend/send-email@1`.
