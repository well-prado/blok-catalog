# baserow

List, create, update and delete rows of a Baserow table through its REST API, in the cloud or self-hosted.

| Node | What it does | Effects |
|---|---|---|
| `baserow/list-rows@1` | Lists a table's rows, a page at a time. `{tableId, search?, filters?, orderBy?, page?, size?}` → `{rows, total, more}` | none |
| `baserow/create-row@1` | Creates a row. `{tableId, fields}` → `{status, id?, row?}` | `baserow.write` |
| `baserow/update-row@1` | Changes a row's fields. Repeating it writes the same values again. `{tableId, rowId, fields}` → `{row}` | `baserow.write` |
| `baserow/delete-row@1` | Moves a row to the trash. `{tableId, rowId}` → `{id}` | `baserow.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Baserow's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`baserow`, provider `baserow`:

- `token`: A database token (secret).
- `apiBase`: Optional. Your Baserow's URL; default https://api.baserow.io.

```bash
blokctl connection add baserow --name baserow --field token=<token>
```

## Writing twice

Baserow takes no idempotency key. So `create-row` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "listRows", "node": "baserow/list-rows@1", "inputs": { "tableId": 7, "filters": { "filter__Name__equal": "Ada" } }, "connect": { "baserow": "baserow" } }
```

```json
{ "name": "createRow", "node": "baserow/create-row@1", "inputs": { "tableId": 7, "fields": { "Name": "Ada" } }, "connect": { "baserow": "baserow" } }
```

```json
{ "name": "updateRow", "node": "baserow/update-row@1", "inputs": { "tableId": 7, "rowId": 1, "fields": { "Name": "Ada" } }, "connect": { "baserow": "baserow" } }
```

```json
{ "name": "deleteRow", "node": "baserow/delete-row@1", "inputs": { "tableId": 7, "rowId": 1 }, "connect": { "baserow": "baserow" } }
```

## Use it

`examples/baserow-list-rows.json` is ejected as `workflows/v1/baserow-list-rows/baserow-list-rows.json`: `POST /baserow/list-rows` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://api.baserow.io/api/redoc/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.3: the contracts say that a field the table does not have is ignored (CAT-59).
- 0.1.0: first release.
