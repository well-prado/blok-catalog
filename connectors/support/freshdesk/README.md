# freshdesk

Create, answer, update and list Freshdesk tickets.

| Node | What it does | Effects |
|---|---|---|
| `freshdesk/create-ticket@1` | Opens a ticket for a requester's address. `{email, subject, html, status?, priority?, tags?, type?, ccEmails?, customFields?}` → `{status, ticket?}` | `freshdesk.write` |
| `freshdesk/reply-ticket@1` | Answers a ticket: the requester gets the e-mail. `{ticketId, html, ccEmails?}` → `{status, id?}` | `freshdesk.reply` |
| `freshdesk/update-ticket@1` | Changes a ticket's status, priority, tags or agent. `{ticketId, status?, priority?, tags?, agentId?, customFields?}` → `{ticket}` | `freshdesk.write` |
| `freshdesk/list-tickets@1` | Lists tickets, the last updated first, a page at a time. `{updatedSince?, email?, limit?, page?}` → `{tickets, more}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Freshdesk's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`freshdesk`, provider `freshdesk`:

- `domain`: The account's subdomain: acme for acme.freshdesk.com.
- `apiKey`: The API key of the agent who acts (secret).
- `apiBase`: Optional. Default https://<domain>.freshdesk.com; the tests point it at the fake.

```bash
blokctl connection add freshdesk --name freshdesk --field domain=<domain> --field apiKey=<apiKey>
```

A status your account made itself (6 and over) is answered as `other`.

## Writing twice

Freshdesk takes no idempotency key. So `create-ticket`, `reply-ticket` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` or `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createTicket", "node": "freshdesk/create-ticket@1", "inputs": { "email": "ada@example.com", "subject": "Help", "html": "<p>It broke</p>" }, "connect": { "freshdesk": "freshdesk" } }
```

```json
{ "name": "replyTicket", "node": "freshdesk/reply-ticket@1", "inputs": { "ticketId": "7", "html": "Fixed" }, "connect": { "freshdesk": "freshdesk" } }
```

```json
{ "name": "updateTicket", "node": "freshdesk/update-ticket@1", "inputs": { "ticketId": "7", "status": "resolved" }, "connect": { "freshdesk": "freshdesk" } }
```

```json
{ "name": "listTickets", "node": "freshdesk/list-tickets@1", "inputs": {}, "connect": { "freshdesk": "freshdesk" } }
```

## Use it

`examples/freshdesk-create-ticket.json` is ejected as `workflows/v1/freshdesk-create-ticket/freshdesk-create-ticket.json`: `POST /freshdesk/create-ticket` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.freshdesk.com/api/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
