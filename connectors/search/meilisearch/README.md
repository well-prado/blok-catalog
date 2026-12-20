# meilisearch

Index, search and delete documents in [Meilisearch](https://www.meilisearch.com/docs/reference/api/overview),
self-hosted or Meilisearch Cloud. The nodes implement the search family interfaces, so an app can swap them for the
typesense or algolia nodes.

| Node | Implements | What it does | Effects |
|---|---|---|---|
| `meilisearch/index@1` | `search/index@1` | `POST /indexes/{index}/documents` (or `PUT` with `mode: "update"`): `{index, documents[], primaryKey?, mode?}` → `{status: "enqueued", taskId, count, enqueuedAt?}` | `meilisearch.write` |
| `meilisearch/search@1` | `search/query@1` | `POST /indexes/{index}/search`: `{index, q?, filter?, limit?, cursor?, facets?, sort?}` → `{hits[], total, cursor?, facets?[{field, values[{value, count}]}]}` | none |
| `meilisearch/delete@1` | `search/delete@1` | `POST /indexes/{index}/documents/delete-batch`: `{index, ids[]}` → `{status: "enqueued", taskId, count, enqueuedAt?}` | `meilisearch.write` |

Errors (the catalog's common codes, each node declares the ones it can throw): `invalid_input` (a 4xx such as a
filter Meilisearch cannot read, or an index uid / cursor refused before sending), `unauthorized` (401, or the
connection lacks `apiKey` or `apiBase`), `forbidden` (403: a wrong key or one without the action), `not_found`
(search on an index that does not exist), `rate_limited` (429), `upstream_unavailable` (a 5xx, a dropped connection,
nothing listening), `timeout` (no answer in 10 s). `rate_limited`, `upstream_unavailable` and `timeout` are retryable:
search only reads, and index and delete act by primary key, so a repeat leaves the same documents.

## Indexing is asynchronous

Meilisearch queues every write as a task. `index` and `delete` answer the task id (`taskId`) as soon as Meilisearch
enqueues it; the change is visible to `search` once the task succeeds (`GET /tasks/{taskId}`). A task can still fail
later (a document without a primary key, say): the node cannot see that.

## Paging

`cursor` is the offset of the next page (an opaque string to the workflow). `total` is `estimatedTotalHits`.

## Connection

`meilisearch`, provider `meilisearch`:

- `apiKey`: an API key with `documents.add`, `documents.delete` and `search` on the indexes (or the master key).
- `apiBase` (required): the server URL, e.g. `https://ms-xxxx.meilisearch.io` or `http://meili:7700`.

```bash
blokctl connection add meilisearch --name meilisearch --field apiKey=<key> --field apiBase=https://<host>
```

## Use it

`examples/meilisearch-search.json` is ejected as `workflows/v1/meilisearch-search/meilisearch-search.json`: `POST
/products/search` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is Meilisearch's documents, search and delete-batch routes on `kit/fake-http.ts`: no
`Authorization` answers 401, a wrong key 403 `invalid_api_key`, a search on a missing index 404 `index_not_found`, a
filter other than `field = value` (joined by `AND`) 400 `invalid_search_filter`. It applies each task at once and
does not serve `/tasks`. A test scripts 401, 429, 5xx or a dropped connection; `timeout` is tested with a fetch that
throws a `TimeoutError`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key, to bind as apiBase and apiKey
```

## Example step

From `examples/meilisearch-search.json`:

```json
{
  "name": "search",
  "node": "meilisearch/search@1",
  "inputs": {
    "index": "products",
    "q": "${request.body.q}",
    "filter": "${request.body.filter}",
    "cursor": "${request.body.cursor}",
    "limit": 20,
    "facets": [
      "brand"
    ]
  },
  "connect": {
    "meilisearch": "meilisearch"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `meilisearch/delete@1`, `meilisearch/index@1`, `meilisearch/search@1` (Plane CAT-14).
