# monday

Create, update and list monday.com items, or run any GraphQL query, through the monday.com API.

| Node | What it does | Effects |
|---|---|---|
| `monday/create-item@1` | Creates an item on a board (create_item), idempotent for 30 minutes on the step's key. `{boardId, name, groupId?, columnValues?, createLabels?}` → `{id, url}` | `monday.write` |
| `monday/update-item@1` | Changes an item's column values (change_multiple_column_values). Repeating it writes the same values again. `{boardId, itemId, columnValues, createLabels?}` → `{id}` | `monday.write` |
| `monday/list-items@1` | Lists a board's items with their column values, a page at a time (items_page, next_items_page). `{boardId?, cursor?, limit?}` → `{items, cursor}` | none |
| `monday/graphql@1` | Runs any monday.com GraphQL query or mutation, for what the other nodes do not cover. The step's key goes as Idempotency-Key. `{query, variables?}` → `{data}` | `monday.write` |

Errors are the catalog's common codes (STANDARD.md), the message in monday.com's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. monday.com answers most refusals with HTTP 200 and an `errors` list: its code is mapped the same way, an exhausted complexity budget included (`rate_limited`).

## Connection

`monday`, provider `monday`:

- `token`: An API token or an OAuth access token (secret).
- `apiVersion`: Optional. The API-Version to pin, default 2026-10.
- `apiBase`: Optional. Default https://api.monday.com; the tests point it at the fake.

```bash
blokctl connection add monday --name monday --field token=<token>
```

## Writing twice

Every mutation sends `ctx.stepKey` as `Idempotency-Key`: for 30 minutes monday.com answers a repeated call with the first
one's result, so a retried step creates nothing twice.

## Steps

```json
{ "name": "createItem", "node": "monday/create-item@1", "inputs": { "boardId": "77", "name": "Ada", "columnValues": { "status": { "label": "Done" } } }, "connect": { "monday": "monday" } }
```

```json
{ "name": "updateItem", "node": "monday/update-item@1", "inputs": { "boardId": "77", "itemId": "901", "columnValues": { "status": { "label": "Done" } } }, "connect": { "monday": "monday" } }
```

```json
{ "name": "listItems", "node": "monday/list-items@1", "inputs": { "boardId": "77" }, "connect": { "monday": "monday" } }
```

```json
{ "name": "graphql", "node": "monday/graphql@1", "inputs": { "query": "{ me { id } }" }, "connect": { "monday": "monday" } }
```

## Use it

`examples/monday-create-item.json` is ejected as `workflows/v1/monday-create-item/monday-create-item.json`: `POST /monday/create-item` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.monday.com/api-reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
