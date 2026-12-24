# zendesk

Opens Zendesk Support tickets through the Support API.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `zendesk/create-ticket@1` | `POST /api/v2/tickets.json`: `{subject, body \| htmlBody, requester?: {email, name?}, priority?, type?, tags?, externalId?}` → `{status: "created", ticketId, ticketStatus, url, replayed}` | `invalid_input` (no comment, a bad requester, 422 RecordInvalid), `unauthorized` (401), `forbidden` (403), `not_found` (404: no such account), `conflict` (the step key reused with another ticket), `rate_limited` (429, with Retry-After), `upstream_unavailable` (5xx, no answer, a dropped connection), `timeout` | `zendesk.write` |
| `zendesk/get-ticket@1` | Reads a ticket. `{ticketId}` → `{ticketId, subject, description, status, priority, type, requesterId, assigneeId, groupId, tags, createdAt, updatedAt, url}` | the common codes | none |
| `zendesk/search-tickets@1` | Finds tickets by words, status, tag, who asked or dates, the last changed first. `{query, page?, limit?}` → `{tickets, total, nextPage}` | the common codes | none |
| `zendesk/update-ticket@1` | Answers a ticket, notes something only agents see, or changes its status, owner, priority or tags. `{ticketId, comment?, commentHtml?, internal?, authorId?, status?, priority?, assigneeId?, groupId?, addTags?, customFields?}` → `{status, ticket}` | the common codes | `zendesk.write` |
| `zendesk/list-comments@1` | Reads a ticket's conversation, the oldest first. `{ticketId, limit?, cursor?}` → `{comments, cursor}` | the common codes | none |
| `zendesk/upsert-user@1` | Creates a person, or updates the one with this email or external id. `{name, email?, externalId?, phone?, organizationId?, tags?, fields?}` → `{userId, email}` | the common codes | `zendesk.write` |
| `zendesk/verify-webhook@1` | Checks the X-Zendesk-Webhook-Signature of a webhook (5 minutes at most) and answers its event, parsed. `{signature, timestamp, body}` → `{type, event}` | the common codes | none |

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

## More steps

`webhookSecret` (optional) is the connection field with the webhook's signing secret, needed by `verify-webhook`.

```json
{ "name": "getTicket", "node": "zendesk/get-ticket@1", "inputs": { "ticketId": 12 }, "connect": { "zendesk": "zendesk" } }
```

```json
{ "name": "searchTickets", "node": "zendesk/search-tickets@1", "inputs": { "query": "status<solved tags:vip" }, "connect": { "zendesk": "zendesk" } }
```

```json
{ "name": "updateTicket", "node": "zendesk/update-ticket@1", "inputs": { "ticketId": 12, "comment": "Fixed", "status": "solved" }, "connect": { "zendesk": "zendesk" } }
```

```json
{ "name": "listComments", "node": "zendesk/list-comments@1", "inputs": { "ticketId": 12 }, "connect": { "zendesk": "zendesk" } }
```

```json
{ "name": "upsertUser", "node": "zendesk/upsert-user@1", "inputs": { "name": "Ana", "email": "ana@example.com" }, "connect": { "zendesk": "zendesk" } }
```

```json
{ "name": "verifyWebhook", "node": "zendesk/verify-webhook@1", "inputs": { "signature": "${request.headers.x-zendesk-webhook-signature}", "timestamp": "${request.headers.x-zendesk-webhook-signature-timestamp}", "body": "${request.rawBody}" }, "connect": { "zendesk": "zendesk" } }
```

## Changelog

### 0.2.0 - 2026-12-24

- `zendesk/get-ticket@1`, `zendesk/search-tickets@1`, `zendesk/update-ticket@1`, `zendesk/list-comments@1`, `zendesk/upsert-user@1` and `zendesk/verify-webhook@1` (new connection field `webhookSecret`).

### 0.1.0 - 2026-12-20

- `zendesk/create-ticket@1`: opens a ticket, with ctx.stepKey as Zendesk's Idempotency-Key.
