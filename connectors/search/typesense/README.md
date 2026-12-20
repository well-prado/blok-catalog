# typesense

Import, search and delete documents in [Typesense](https://typesense.org/docs/latest/api/), self-hosted or Typesense
Cloud. The nodes implement the search family interfaces, so an app can swap them for the meilisearch or algolia
nodes. The collection (and its schema) must exist: create it once, outside a workflow.

| Node | Implements | What it does | Effects |
|---|---|---|---|
| `typesense/index@1` | `search/index@1` | `POST /collections/{index}/documents/import?action=upsert` (JSONL): `{index, documents[], action?}` → `{status: "indexed", count, failed[{position, error}]}` | `typesense.write` |
| `typesense/search@1` | `search/query@1` | `GET /collections/{index}/documents/search`: `{index, q?, queryBy, filter?, limit?, cursor?, facets?, sort?}` → `{hits[], total, cursor?, facets?[{field, values[{value, count}]}]}` | none |
| `typesense/delete@1` | `search/delete@1` | `DELETE /collections/{index}/documents?filter_by=id:[...]`: `{index, ids[]}` → `{status: "deleted", count}` | `typesense.write` |

Errors (the catalog's common codes): `invalid_input` (a 4xx such as a filter Typesense cannot parse; every document
of an import refused; a missing `queryBy`, a bad cursor or an id with a backtick, refused before sending),
`unauthorized` (401: a wrong key; or the connection lacks `apiKey` or `apiBase`), `forbidden` (403), `not_found` (the
collection does not exist), `rate_limited` (429), `upstream_unavailable` (a 5xx such as 503 "Not Ready or Lagging", a
dropped connection, nothing listening), `timeout` (no answer in 10 s). `rate_limited`, `upstream_unavailable` and
`timeout` are retryable: search only reads, an upsert and a delete by id leave the same state when repeated.

## Indexing is synchronous

Unlike Meilisearch and Algolia, Typesense indexes during the import request: there is no task id. The import answers
one line per document, and Typesense answers HTTP 200 even when some are refused: the node returns those in `failed`
(position in `documents`, Typesense's error) and indexes the rest. When every document is refused, nothing was done
and the node fails with `invalid_input`. A numeric `id` is sent as a string (Typesense ids are strings).

## Search

Typesense requires `queryBy` (the fields to search, e.g. `title,description`); it is optional in the contract only to
cover `search/query@1`, and the node fails with `invalid_input` without it. An empty `q` is sent as `*`. `cursor` is
the next page number; `limit` is at most 250 (Typesense's `per_page` cap).

## Connection

`typesense`, provider `typesense`:

- `apiKey`: a key with `documents:import`, `documents:search` and `documents:delete` (or the admin key). Sent as the
  `X-TYPESENSE-API-KEY` header.
- `apiBase` (required): the node or cluster URL, e.g. `https://xxx.a1.typesense.net` or `http://typesense:8108`.

```bash
blokctl connection add typesense --name typesense --field apiKey=<key> --field apiBase=https://<host>
```

## Use it

`examples/typesense-index.json` is ejected as `workflows/v1/typesense-index/typesense-index.json`: `POST
/products/index` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is Typesense's import, search and delete-by-filter routes on `kit/fake-http.ts`, with one collection,
`products`, whose schema requires a string `title`: a wrong key answers 401, another collection 404, a missing
`query_by` or a filter other than `field:=value` / `id:[...]` 400. A test scripts 403, 429, 503 or a dropped
connection; `timeout` is tested with a fetch that throws a `TimeoutError`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key, to bind as apiBase and apiKey
```

## Example step

From `examples/typesense-index.json`:

```json
{
  "name": "index",
  "node": "typesense/index@1",
  "inputs": {
    "index": "products",
    "documents": "${request.body.products}"
  },
  "connect": {
    "typesense": "typesense"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `typesense/delete@1`, `typesense/index@1`, `typesense/search@1` (Plane CAT-14).
