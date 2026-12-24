# directus

The items and files of a Directus project: list, read, create, update, delete and upload.

| Node | What it does | Effects |
|---|---|---|
| `directus/list-items@1` | Lists the items of a collection, filtered and sorted. `{collection, filter?, search?, sort?, fields?, limit?, page?}` → `{items, total}` | none |
| `directus/get-item@1` | Reads one item. `{collection, id, fields?}` → `{item}` | none |
| `directus/create-item@1` | Creates an item. `{collection, data}` → `{status, item?}` | `directus.write` |
| `directus/update-item@1` | Changes the fields given of one item. `{collection, id, data}` → `{item}` | `directus.write` |
| `directus/delete-item@1` | Deletes an item; one that is not there is no error. `{collection, id}` → `{deleted}` | `directus.write` |
| `directus/upload-file@1` | Uploads a file to the project's library. `{filename, contentBase64, contentType, title?, folder?}` → `{status, fileId?, size?}` | `directus.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Directus's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`directus`, provider `directus`:

- `url`: The project's address.
- `token`: A user's static token (secret): the user's page, Token.

```bash
blokctl connection add directus --name directus --field url=<url> --field token=<token>
```

Directus answers `forbidden`, not `not_found`, for a collection or an item that does not exist, so as not to tell. It also ignores a field the
collection does not have: check the item create-item and update-item answer.

## Writing twice

Directus takes no idempotency key. So `create-item`, `upload-file` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "listItems", "node": "directus/list-items@1", "inputs": { "collection": "articles", "filter": { "views": { "_gt": 1 } }, "sort": [ "-views" ], "fields": [ "id", "title" ], "limit": 1, "page": 2 }, "connect": { "directus": "directus" } }
```

```json
{ "name": "getItem", "node": "directus/get-item@1", "inputs": { "collection": "articles", "id": "1" }, "connect": { "directus": "directus" } }
```

```json
{ "name": "createItem", "node": "directus/create-item@1", "inputs": { "collection": "articles", "data": { "title": "Olá", "views": 3 } }, "connect": { "directus": "directus" } }
```

```json
{ "name": "updateItem", "node": "directus/update-item@1", "inputs": { "collection": "articles", "id": "1", "data": { "views": 3 } }, "connect": { "directus": "directus" } }
```

```json
{ "name": "deleteItem", "node": "directus/delete-item@1", "inputs": { "collection": "articles", "id": "1" }, "connect": { "directus": "directus" } }
```

```json
{ "name": "uploadFile", "node": "directus/upload-file@1", "inputs": { "filename": "a.txt", "contentBase64": "b2k=", "contentType": "text/plain", "title": "A" }, "connect": { "directus": "directus" } }
```

## Use it

`examples/directus-list-items.json` is ejected as `workflows/v1/directus-list-items/directus-list-items.json`: `POST /directus/list-items` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://directus.io/docs/api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
