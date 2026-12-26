# trello

Create, change, list and comment on Trello cards through the Trello REST API.

| Node | What it does | Effects |
|---|---|---|
| `trello/create-card@1` | Creates a card in a list. `{listId, name, description?, due?, labelIds?, memberIds?, position?}` → `{status, id?, url?}` | `trello.write` |
| `trello/update-card@1` | Changes a card, moves it to another list, or archives it. Repeating it writes the same values again. `{cardId, name?, description?, listId?, due?, archived?}` → `{id, listId, archived, url}` | `trello.write` |
| `trello/list-cards@1` | Lists the open cards of a board or of one list. `{boardId?, listId?}` → `{cards}` | none |
| `trello/add-comment@1` | Comments on a card. `{cardId, text}` → `{status, id?}` | `trello.write` |
| `trello/get-card@1` | Reads a card. `{cardId}` → `{id, name, description, listId, boardId, due, dueComplete, closed, labels, memberIds, url, lastActivity}` | none |
| `trello/delete-card@1` | Erases a card for good. To archive it, use trello/update-card@1. `{cardId}` → `{deleted}` | `trello.delete` |
| `trello/add-checklist@1` | Adds a checklist to a card, with its items. `{cardId, name, items}` → `{status, checklistId?}` | `trello.write` |
| `trello/attach-link@1` | Attaches a link, or a public file by its address, to a card. `{cardId, url, name?, cover?}` → `{status, attachmentId?}` | `trello.write` |
| `trello/list-boards@1` | Lists the open boards of whoever gave the token. `{}` → `{boards}` | none |
| `trello/list-lists@1` | Lists a board's lists, left to right. `{boardId}` → `{lists}` | none |
| `trello/verify-webhook@1` | Checks the X-Trello-Webhook of a webhook and answers its event, parsed. `{signature, callbackUrl, body}` → `{type, event}` | none |
| `trello/ensure-webhook@1` | Leaves one webhook of a board, list, card or member at an address, however many times it runs. `{url, modelId, description?, webhookId?}` → `{status, webhookId}` | `trello.webhook` |
| `trello/delete-webhook@1` | Deletes a webhook by its id, or every one at a url. `{webhookId?, url?, modelId}` → `{deleted}` | `trello.webhook` |

Errors are the catalog's common codes (STANDARD.md), the message in Trello's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## The webhook registers itself

`ensure-webhook` leaves one webhook at the address, whether it runs once or a hundred times. Trello signs with the Power-Up's secret (the connection's appSecret), so there is none to set. The route must be up and answer HEAD with 200 when this runs (see the README).

```json
{"name": "webhook", "node": "trello/ensure-webhook@1", "inputs": {"url": "${env.BLOK_PUBLIC_URL}/hooks/trello", "modelId": "b1", "webhookId": "${kept.rows.0.webhook_id}"}, "connect": {"trello": "trello"}}
```

Keep the `webhookId` in a table, one row for each environment, and give the id back on the next run: a new domain then moves the same
webhook, and a preview makes one of its own instead of taking production's. Any other webhook at the same url is deleted: the address
is this step's alone. The recipe `service-webhooks` has the table, the hourly check and the run at publish.

Trello asks for the address with `HEAD` before it makes a webhook, and wants 200. Beside the `POST` route, have a `GET` one at the
same path whose workflow only answers `{"ok": true}`: BLOK answers `HEAD` with it.

## Connection

`trello`, provider `trello`:

- `key`: The Power-Up's API key.
- `token`: A token of the user who authorized it (secret).
- `apiBase`: Optional. Default https://api.trello.com; the tests point it at the fake.

```bash
blokctl connection add trello --name trello --field key=<key> --field token=<token>
```

## Writing twice

Trello takes no idempotency key. So `create-card`, `add-comment` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createCard", "node": "trello/create-card@1", "inputs": { "listId": "l1", "name": "Call Ada", "position": "top" }, "connect": { "trello": "trello" } }
```

```json
{ "name": "updateCard", "node": "trello/update-card@1", "inputs": { "cardId": "c1", "listId": "l1" }, "connect": { "trello": "trello" } }
```

```json
{ "name": "listCards", "node": "trello/list-cards@1", "inputs": { "boardId": "b1" }, "connect": { "trello": "trello" } }
```

```json
{ "name": "addComment", "node": "trello/add-comment@1", "inputs": { "cardId": "c1", "text": "Done" }, "connect": { "trello": "trello" } }
```

## Use it

`examples/trello-create-card.json` is ejected as `workflows/v1/trello-create-card/trello-create-card.json`: `POST /trello/create-card` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.atlassian.com/cloud/trello/rest/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## More steps

Before Trello keeps a webhook it asks for its address with HEAD: the route must answer 200 to that too.

Connection fields added in this version:

- `appSecret`: Optional. The Power-Up's API secret (secret), for verify-webhook.

```json
{ "name": "getCard", "node": "trello/get-card@1", "inputs": { "cardId": "c1" }, "connect": { "trello": "trello" } }
```

```json
{ "name": "deleteCard", "node": "trello/delete-card@1", "inputs": { "cardId": "c1" }, "connect": { "trello": "trello" } }
```

```json
{ "name": "addChecklist", "node": "trello/add-checklist@1", "inputs": { "cardId": "c1", "name": "Launch", "items": [ "Test", "Tell" ] }, "connect": { "trello": "trello" } }
```

```json
{ "name": "attachLink", "node": "trello/attach-link@1", "inputs": { "cardId": "c1", "url": "https://example.com" }, "connect": { "trello": "trello" } }
```

```json
{ "name": "listBoards", "node": "trello/list-boards@1", "inputs": {}, "connect": { "trello": "trello" } }
```

```json
{ "name": "listLists", "node": "trello/list-lists@1", "inputs": { "boardId": "b1" }, "connect": { "trello": "trello" } }
```

```json
{ "name": "verifyWebhook", "node": "trello/verify-webhook@1", "inputs": { "signature": "${request.headers.x-trello-webhook}", "callbackUrl": "https://example.com/trello", "body": "${request.rawBody}" }, "connect": { "trello": "trello" } }
```

## Changelog

- 0.2.0: `trello/get-card@1`, `trello/delete-card@1`, `trello/add-checklist@1`, `trello/attach-link@1`, `trello/list-boards@1`, `trello/list-lists@1` and `trello/verify-webhook@1`.
- 0.1.0: first release.
