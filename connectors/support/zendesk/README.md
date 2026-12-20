# zendesk

Opens Zendesk Support tickets through the Support API.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `zendesk/create-ticket@1` | `POST /api/v2/tickets.json`: `{subject, body \| htmlBody, requester?: {email, name?}, priority?, type?, tags?, externalId?}` → `{status: "created", ticketId, ticketStatus, url, replayed}` | `invalid_input` (no comment, a bad requester, 422 RecordInvalid), `unauthorized` (401), `forbidden` (403), `not_found` (404: no such account), `conflict` (the step key reused with another ticket), `rate_limited` (429, with Retry-After), `upstream_unavailable` (5xx, no answer, a dropped connection), `timeout` | `zendesk.write` |

## Connection

`zendesk`, provider `zendesk`:

- `subdomain`: `acme` for `https://acme.zendesk.com`.
- `email` and `apiToken`: an agent's email and an API token (Admin Center > Apps and integrations > Zendesk API),
  sent as Basic `{email}/token:{apiToken}`. Or `oauthToken`: an OAuth access token, sent as Bearer.
- `apiBase` (optional): another base URL, the fake in tests. Default `https://{subdomain}.zendesk.com`.

No secret appears in an error message. A connection missing its credentials is a configuration error (no code, a 500)
and nothing is sent.

```bash
blokctl connection add zendesk --name zendesk --field subdomain=acme --field email=agent@acme.com --field apiToken=<token>
```

## Sending twice

Zendesk accepts an `Idempotency-Key` on ticket creation, and the node sends `ctx.stepKey`. A step retried after a
timeout or a 5xx, or replayed after a crash, gets the ticket the first request made (`replayed: true`) and Zendesk
opens no second one; so `timeout` and `upstream_unavailable` are retryable. Zendesk keeps a key for about two hours.
The same key with another payload is refused (`conflict`). Outside a run (`ctx.stepKey` null) no key is sent.

## Use it

`examples/zendesk-ticket.json` is ejected as `workflows/v1/zendesk-ticket/zendesk-ticket.json`: `POST /support/tickets`
for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is the tickets endpoint on `kit/fake-http.ts`: Basic or Bearer auth (else 401), 422 RecordInvalid
without a comment, and the Idempotency-Key replay (`x-idempotency-lookup: hit`) or 400 `IdempotentRequestError`. A test
scripts 403, 404, 429, 5xx or a dropped connection. `tests/cases.test.ts` runs each node's `<name>.test.json` too.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and credentials
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "ticket",
    "node": "zendesk/create-ticket@1",
    "inputs": {
      "subject": "${request.body.subject}",
      "body": "${request.body.message}",
      "requester": {
        "email": "${request.body.email}"
      },
      "tags": [
        "blok"
      ]
    },
    "connect": {
      "zendesk": "zendesk"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- `zendesk/create-ticket@1`: opens a ticket, with ctx.stepKey as Zendesk's Idempotency-Key.
