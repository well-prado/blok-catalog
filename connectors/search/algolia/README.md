# algolia

Save, search and delete records in an [Algolia](https://www.algolia.com/doc/rest-api/search/) index through the
Search REST API. The nodes implement the search family interfaces, so an app can swap them for the meilisearch or
typesense nodes.

| Node | Implements | What it does | Effects |
|---|---|---|---|
| `algolia/index@1` | `search/index@1` | `POST /1/indexes/{index}/batch` with `updateObject` per document: `{index, documents[], idField?}` → `{status: "enqueued", taskId, count}` | `algolia.write` |
| `algolia/search@1` | `search/query@1` | `POST /1/indexes/{index}/query`: `{index, q?, filter?, limit?, cursor?, facets?}` → `{hits[], total, cursor?, facets?[{field, values[{value, count}]}]}` | none |
| `algolia/delete@1` | `search/delete@1` | `POST /1/indexes/{index}/batch` with `deleteObject` per id: `{index, ids[]}` → `{status: "enqueued", taskId, count}` | `algolia.write` |

Errors (the catalog's common codes): `invalid_input` (a 4xx such as filters Algolia cannot parse; a document with
neither `objectID` nor `idField`, or a bad cursor, refused before sending), `unauthorized` (401, or the connection
lacks `appId` or `apiKey`), `forbidden` (403: `Invalid Application-ID or API key`, or a key without the ACL),
`quota_exceeded` (a 403 about the record quota, on writes), `not_found` (search on an index that does not exist),
`rate_limited` (429), `upstream_unavailable` (a 5xx, a dropped connection, nothing listening), `timeout` (no answer in
10 s). `rate_limited`, `upstream_unavailable` and `timeout` are retryable: search only reads, and a save or delete by
objectID leaves the same records when repeated.

## Indexing is asynchronous

Algolia publishes a batch as a task. `index` and `delete` answer its `taskId` as soon as Algolia accepts the batch;
the change is searchable once the task is published (`GET /1/indexes/{index}/task/{taskId}`).

## Record ids

Each document is saved under its `objectID` (a whole-record replace, `updateObject`). A document without one takes
it from `idField` (default `id`), turned into a string; one with neither is refused before anything is sent. `search`
answers each record with its `objectID`, without `_highlightResult`, `_snippetResult` and `_rankingInfo`. `cursor` is
the next page number (Algolia serves at most 1000 hits per query).

## Connection

`algolia`, provider `algolia`:

- `appId`: the application id. `apiKey`: a key with `addObject`, `deleteObject` and `search` (the Write API key works).
- `apiBase` (optional): one host for every call. Without it, writes go to `https://{appId}.algolia.net` and searches
  to `https://{appId}-dsn.algolia.net`. The nodes do not fall back to Algolia's other hosts: a down host is
  `upstream_unavailable`, and a durable run retries the step.

```bash
blokctl connection add algolia --name algolia --field appId=<app id> --field apiKey=<key>
```

## Use it

`examples/algolia-catalog.json` is ejected as `workflows/v1/algolia-catalog/algolia-catalog.json`: `PUT
/products/index` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is Algolia's batch and query routes on `kit/fake-http.ts`: a wrong app id or key answers 403, a query
on a missing index 404 `Index does not exist`, filters other than `field:value` (joined by `AND`) 400. It applies each
task at once and does not serve the task route. A test scripts 401, the quota 403, 429, 5xx or a dropped connection;
`timeout` and the default hosts are tested with a stand-in fetch.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, app id and key, to bind as apiBase, appId and apiKey
```

## Example step

From `examples/algolia-catalog.json`:

```json
{
  "name": "save",
  "node": "algolia/index@1",
  "inputs": {
    "index": "products",
    "documents": [
      "${request.body.product}"
    ],
    "idField": "sku"
  },
  "connect": {
    "algolia": "algolia"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `algolia/delete@1`, `algolia/index@1`, `algolia/search@1` (Plane CAT-14).
