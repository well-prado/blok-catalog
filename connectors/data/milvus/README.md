# milvus

Write, search and delete vectors in Milvus or Zilliz Cloud, as vector/upsert@1 and vector/query@1.

| Node | What it does | Effects |
|---|---|---|
| `milvus/upsert@1` | Writes vectors with their metadata by id; the same id again replaces it. `{collection, items}` → `{upserted}` | `milvus.write` |
| `milvus/query@1` | Finds the nearest vectors, only those whose metadata equals the filter (a list value matches any of its values). `{collection, vector, topK, filter?, fields?}` → `{matches}` | none |
| `milvus/delete-vectors@1` | Deletes vectors by id; one that is not there is no error. `{collection, ids}` → `{deleted}` | `milvus.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Milvus's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. Milvus answers most refusals with HTTP 200 and a `code`: the message picks the common code.

## Connection

`milvus`, provider `milvus`:

- `url`: The server's address, e.g. http://milvus:19530 or the Zilliz Cloud cluster endpoint.
- `token`: user:password, or the Zilliz Cloud API key (secret).
- `idField`: Optional. The primary key's name; default id.
- `vectorField`: Optional. The vector field's name; default vector.
- `database`: Optional. Default the server's default database.

```bash
blokctl connection add milvus --name milvus --field url=<url> --field token=<token>
```

The collection's primary key should be a VarChar (a 64-bit integer key loses digits in JSON), and its dynamic field on, so that
`metadata` needs no column of its own.

## Steps

```json
{ "name": "upsert", "node": "milvus/upsert@1", "inputs": { "collection": "docs", "items": [ { "id": "a", "vector": [ 0.1, 0.2 ], "metadata": { "lang": "pt" } } ] }, "connect": { "milvus": "milvus" } }
```

```json
{ "name": "query", "node": "milvus/query@1", "inputs": { "collection": "docs", "vector": [ 0.1, 0.2 ], "topK": 1, "filter": { "lang": "pt", "tag": [ "a", "b" ] } }, "connect": { "milvus": "milvus" } }
```

```json
{ "name": "deleteVectors", "node": "milvus/delete-vectors@1", "inputs": { "collection": "docs", "ids": [ "a" ] }, "connect": { "milvus": "milvus" } }
```

## Use it

`examples/milvus-query.json` is ejected as `workflows/v1/milvus-query/milvus-query.json`: `POST /milvus/query` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://milvus.io/api-reference/restful/v2.6.x/About.md) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.2: a collection that does not exist is `not_found`, not `invalid_input`.
- 0.1.0: first release.
