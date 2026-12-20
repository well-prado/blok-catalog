# qdrant

Stores and searches embeddings in [Qdrant](https://qdrant.tech) through its REST API. With an embed node
(`voyage/embed@1`, `openai/embed@1`) and a reranker (`cohere/rerank@1`, `voyage/rerank@1`) it makes RAG out of
catalog nodes alone.

| Node | Implements | What it does | Effects |
|---|---|---|---|
| `qdrant/upsert@1` | `vector/upsert@1` | `PUT /collections/{collection}/points?wait=true`: `{collection, items: [{id, vector, metadata?}], using?}` → `{upserted}` | `qdrant.write` |
| `qdrant/query@1` | `vector/query@1` | `POST /collections/{collection}/points/query`: `{collection, vector, topK, filter?, using?, scoreThreshold?}` → `{matches: [{id, score, metadata}]}`, best first | none |

Errors (both): `invalid_input` (refused before sending, or Qdrant's 400: wrong dimension, bad filter), `unauthorized`
(401), `forbidden` (403: a read-only key writing), `not_found` (404: no such collection), `rate_limited` (429),
`upstream_unavailable` (5xx, a dropped connection, nothing listening), `timeout` (10 s). The last three are retryable:
an upsert by id writes the same point again, and a query reads only.

## Connection

`qdrant`, provider `qdrant`:

- `apiBase`: the Qdrant URL, e.g. `https://<cluster>.cloud.qdrant.io:6333` or `http://localhost:6333`. Required.
- `apiKey` (optional): sent as the `api-key` header; never in an error message. Leave it out for a local Qdrant
  without one.

```bash
blokctl connection add qdrant --name qdrant --field apiBase=https://<cluster>.cloud.qdrant.io:6333 --field apiKey=<key>
```

The collection must exist with the vectors' size and distance (create it once in the Qdrant console or with
`http/request@1`); the nodes never create one.

## Ids

The `vector/*` interfaces give every item a string id; Qdrant takes only an unsigned integer or a UUID. A UUID id is
used as is (lower case); any other string (`doc-1#0`) maps to the same version 5 UUID every time, so upserting the
same id again overwrites its point. The string itself is kept in the payload as `_blokId` (a reserved metadata key)
and `qdrant/query@1` answers it as the id. A point written by something else, without `_blokId`, answers Qdrant's id
as a string (`"7"`).

## Metadata and filter shape

The catalog's gate wants every output object closed (`"additionalProperties": false`), and metadata is the app's own
keys. On input, `metadata` (and `filter`) is an object whose **keys are free and values are typed**:
`"additionalProperties"` is a schema that allows a string, a finite number, a boolean or a list of strings (BLOK's
validator reads `additionalProperties`, not `patternProperties`). On output, `metadata` is declared with no type, the
way search hits are: the node itself only ever answers values of those types. Those are the types Pinecone allows too, so the same item moves between both stores, and a value never needs
a second `JSON.parse`. On read, a payload value outside that shape (a nested object, null, a list of numbers that
something else wrote) is left out of `metadata`.

`filter` is an equality filter in the same shape: every key must equal its value; a list matches when any of its
values is there (`match.any`); a fractional number is a closed `range` (Qdrant's `match` takes only integers,
strings and booleans). A richer Qdrant filter (ranges, `should`, geo) needs `http/request@1`.

## Use it

`examples/qdrant-rag.json` is ejected as `workflows/v1/qdrant-rag/qdrant-rag.json`: `POST /qdrant/rag` for a
signed-in caller stores a chunk with its owner and answers the 5 nearest chunks of that owner, every error code given
a status.

## Fake and tests

`fake/server.ts` is Qdrant's upsert and query on `kit/fake-http.ts`: one collection `docs` of 3-dimensional cosine
vectors; a wrong `api-key` answers 401, an unknown collection 404, a wrong dimension or a non-UUID string id 400.
Tests script 403, 429, 5xx and a dropped connection; a server that never answers stands for the timeout. The fake
does not cover Qdrant's full filter language, sparse vectors or sharding.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key
```

## Example step

From `examples/qdrant-rag.json`:

```json
{
  "name": "store",
  "node": "qdrant/upsert@1",
  "inputs": {
    "collection": "docs",
    "items": [
      {
        "id": "${request.body.chunkId}",
        "vector": "${request.body.chunkVector}",
        "metadata": {
          "owner": "${auth.subject}",
          "text": "${request.body.chunkText}"
        }
      }
    ]
  },
  "connect": {
    "qdrant": "qdrant"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `qdrant/query@1`, `qdrant/upsert@1` (Plane CAT-15).
