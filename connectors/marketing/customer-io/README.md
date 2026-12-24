# customer-io

Keep Customer.io's people up to date, track what they do and send transactional e-mail.

| Node | What it does | Effects |
|---|---|---|
| `customer-io/identify@1` | Adds a person, or updates the one with that id: attributes left out stay as they were. `{personId, attributes?}` → `{updated}` | `customer_io.write` |
| `customer-io/track-event@1` | Records that a person did something; campaigns can start from it. `{personId, name, data?, timestamp?}` → `{status}` | `customer_io.event` |
| `customer-io/send-email@1` | Sends a transactional e-mail from a template made in Customer.io. `{templateId, to, personId, data?}` → `{status, deliveryId?}` | `email.send` |
| `customer-io/verify-webhook@1` | Checks the X-CIO-Signature of a reporting webhook and answers what happened to a message. `{signature, timestamp, body}` → `{objectType, metric, event}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Customer.io's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`customer-io`, provider `customer-io`:

- `siteId`: The workspace's Site ID.
- `trackKey`: The Track API key (secret).
- `appKey`: The App API key (secret); send-email needs it.
- `region`: Optional. eu for an account in Europe; default us.
- `apiBase`: Optional. Default https://track.customer.io (and https://api.customer.io for send-email); the tests point it at the fake.

```bash
blokctl connection add customer-io --name customer-io --field siteId=<siteId> --field trackKey=<trackKey>
```

## Writing twice

Customer.io takes no idempotency key. So `track-event`, `send-email` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "identify", "node": "customer-io/identify@1", "inputs": { "personId": "u1", "attributes": { "email": "ada@example.com", "plan": "pro" } }, "connect": { "customer-io": "customer-io" } }
```

```json
{ "name": "trackEvent", "node": "customer-io/track-event@1", "inputs": { "personId": "u1", "name": "purchase", "data": { "total": 12.5 } }, "connect": { "customer-io": "customer-io" } }
```

```json
{ "name": "sendEmail", "node": "customer-io/send-email@1", "inputs": { "templateId": "3", "to": "ada@example.com", "personId": "u1", "data": { "code": "1234" } }, "connect": { "customer-io": "customer-io" } }
```

## Use it

`examples/customer-io-identify.json` is ejected as `workflows/v1/customer-io-identify/customer-io-identify.json`: `POST /customer-io/identify` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.customer.io/integrations/api/track/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## More steps

Connection fields added in this version:

- `webhookSecret`: Optional. The reporting webhook's signing key (secret), for verify-webhook.

```json
{ "name": "verifyWebhook", "node": "customer-io/verify-webhook@1", "inputs": { "signature": "${request.headers.x-cio-signature}", "timestamp": "${request.headers.x-cio-timestamp}", "body": "${request.rawBody}" }, "connect": { "customer-io": "customer-io" } }
```

## Changelog

- 0.2.0: `customer-io/verify-webhook@1`.
- 0.1.0: first release.
