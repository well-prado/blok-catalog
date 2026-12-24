# weaviate

Write, search and delete vectors in Weaviate, as vector/upsert@1 and vector/query@1.

| Node | What it does | Effects |
|---|---|---|
| `weaviate/upsert@1` | Writes vectors with their metadata by id; the same id again replaces it. `{collection, items, tenant?}` → `{upserted}` | `weaviate.write` |
| `weaviate/query@1` | Finds the nearest vectors, only those whose metadata equals the filter. `{collection, vector, topK, filter?, fields?, tenant?}` → `{matches}` | none |
| `weaviate/delete-vector@1` | Deletes one vector by id; one that is not there is not_found. `{collection, id, tenant?}` → `{deleted}` | `weaviate.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Weaviate's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`weaviate`, provider `weaviate`:

- `url`: The server's address, e.g. https://my-cluster.weaviate.cloud.
- `apiKey`: Optional (secret). A server without authentication takes none.

```bash
blokctl connection add weaviate --name weaviate --field url=<url>
```

A `collection` is Weaviate's class, so it starts with a capital letter. Weaviate only takes UUIDs as ids: any other id is turned into
one, always the same, and kept in the property `blokId`, which `query` answers back. The vectors are yours: `upsert` sends them, no
Weaviate module makes them.

## Steps

```json
{ "name": "upsert", "node": "weaviate/upsert@1", "inputs": { "collection": "Documents", "items": [ { "id": "11111111-1111-4111-8111-111111111111", "vector": [ 0.1, 0.2 ], "metadata": { "lang": "pt" } } ] }, "connect": { "weaviate": "weaviate" } }
```

```json
{ "name": "query", "node": "weaviate/query@1", "inputs": { "collection": "Documents", "vector": [ 0.1, 0.2 ], "topK": 1, "filter": { "lang": "pt" }, "fields": [ "lang" ] }, "connect": { "weaviate": "weaviate" } }
```

```json
{ "name": "deleteVector", "node": "weaviate/delete-vector@1", "inputs": { "collection": "Documents", "id": "11111111-1111-4111-8111-111111111111" }, "connect": { "weaviate": "weaviate" } }
```

## Use it

`examples/weaviate-query.json` is ejected as `workflows/v1/weaviate-query/weaviate-query.json`: `POST /weaviate/query` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.weaviate.io/weaviate/api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
