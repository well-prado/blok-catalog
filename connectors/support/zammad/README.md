# zammad

Open, change, read and answer Zammad tickets through its REST API.

| Node | What it does | Effects |
|---|---|---|
| `zammad/create-ticket@1` | Opens a ticket with its first message. `{title, group, customer, body, html?, internal?, fromCustomer?, priority?, state?, tags?}` → `{status, id?, number?}` | `zammad.write` |
| `zammad/update-ticket@1` | Changes a ticket's state, priority, group, owner or title. Repeating it writes the same values again. `{ticketId, title?, group?, state?, priority?, owner?, pendingUntil?}` → `{id, number, title, stateId, priorityId, customerId, ownerId, updatedAt}` | `zammad.write` |
| `zammad/get-ticket@1` | Reads a ticket and its messages. `{ticketId}` → `{ticket, messages}` | none |
| `zammad/add-article@1` | Adds a note to a ticket, or answers the customer by e-mail. `{ticketId, body, subject?, html?, emailTo?, internal?}` → `{status, id?}` | `zammad.write`, `email.send` |

Errors are the catalog's common codes (STANDARD.md), the message in Zammad's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`zammad`, provider `zammad`:

- `url`: The Zammad site's address, e.g. https://support.example.com.
- `token`: An access token with ticket.agent (secret): Profile, Token Access.

```bash
blokctl connection add zammad --name zammad --field url=<url> --field token=<token>
```

## Writing twice

Zammad takes no idempotency key. So `create-ticket`, `add-article` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createTicket", "node": "zammad/create-ticket@1", "inputs": { "title": "Help me!", "group": "Users", "customer": "ada@example.com", "body": "It broke", "fromCustomer": true }, "connect": { "zammad": "zammad" } }
```

```json
{ "name": "updateTicket", "node": "zammad/update-ticket@1", "inputs": { "ticketId": 5, "state": "closed" }, "connect": { "zammad": "zammad" } }
```

```json
{ "name": "getTicket", "node": "zammad/get-ticket@1", "inputs": { "ticketId": 5 }, "connect": { "zammad": "zammad" } }
```

```json
{ "name": "addArticle", "node": "zammad/add-article@1", "inputs": { "ticketId": 5, "body": "Looking into it" }, "connect": { "zammad": "zammad" } }
```

## Use it

`examples/zammad-create-ticket.json` is ejected as `workflows/v1/zammad-create-ticket/zammad-create-ticket.json`: `POST /zammad/create-ticket` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.zammad.org/en/latest/api/intro.html) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
