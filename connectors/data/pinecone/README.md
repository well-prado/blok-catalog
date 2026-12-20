# pinecone

Stores and searches embeddings in a [Pinecone](https://www.pinecone.io) index through its data-plane REST API
(`X-Pinecone-Api-Version: 2025-10`). With an embed node (`voyage/embed@1`, `openai/embed@1`) and a reranker
(`cohere/rerank@1`, `voyage/rerank@1`) it makes RAG out of catalog nodes alone.

| Node | Implements | What it does | Effects |
|---|---|---|---|
| `pinecone/upsert@1` | `vector/upsert@1` | `POST /vectors/upsert`: `{items: [{id, vector, metadata?}], namespace?}` → `{upserted}` | `pinecone.write` |
| `pinecone/query@1` | `vector/query@1` | `POST /query`: `{vector, topK, namespace?, filter?}` → `{matches: [{id, score, metadata}]}`, best first | none |

Errors (both): `invalid_input` (refused before sending, or Pinecone's 400: wrong dimension, a request over 2 MB),
`unauthorized` (no `apiKey`, or 401), `forbidden` (403), `not_found` (404: no such index), `quota_exceeded` (429 for
the month's read or write units: not retried), `rate_limited` (other 429), `upstream_unavailable` (5xx, a dropped
connection, nothing listening), `timeout` (10 s). The last three are retryable: an upsert by id writes the same vector
again, and a query reads only.

## Connection

`pinecone`, provider `pinecone`:

- `apiKey`: sent as the `Api-Key` header; never in an error message.
- `indexHost`: the index's data-plane host, as the console or `describe_index` shows it
  (`my-index-abc123.svc.aped-1234.pinecone.io`); `https://` is added when it has no scheme. One connection is one index.
- `apiBase` (optional): a base URL that wins over `indexHost` (a proxy, or the fake).

```bash
blokctl connection add pinecone --name pinecone --field apiKey=<key> --field indexHost=<index host>
```

## Namespace and collection

The index is the connection's; inside it Pinecone has namespaces. Both nodes take `namespace` (Pinecone's word) and
`collection` (the `vector/*` interfaces' word) as the same thing: give either one, or both equal; none is the default
namespace. A workflow written against `vector/upsert@1` passes `collection` and lands in that namespace.

## Metadata and filter shape

The catalog's gate wants every output object closed (`"additionalProperties": false`), and metadata is the app's own
keys. On input, `metadata` (and `filter`) is an object whose **keys are free and values are typed**:
`"additionalProperties"` is a schema that allows a string, a finite number, a boolean or a list of strings (BLOK's
validator reads `additionalProperties`, not `patternProperties`). On output, `metadata` is declared with no type, the
way search hits are: the node itself only ever answers values of those types. Those are exactly Pinecone's metadata types (no null, no nesting), and the same shape as `qdrant/*`, so an
item moves between both. Empty metadata is not sent; a vector without any answers `metadata: {}`.

`filter` is an equality filter in the same shape: a scalar becomes `$eq`, a list `$in`, all keys ANDed. A richer
Pinecone filter (`$gt`, `$or`) needs `http/request@1`.

## Use it

`examples/pinecone-rag.json` is ejected as `workflows/v1/pinecone-rag/pinecone-rag.json`: `POST /pinecone/rag` for
a signed-in caller stores a chunk with its owner in namespace `docs` and answers the 5 nearest chunks of that owner.

## Fake and tests

`fake/server.ts` is the index data plane's upsert and query on `kit/fake-http.ts`: 3-dimensional cosine vectors in
namespaces; a wrong `Api-Key` answers 401, a wrong dimension 400, in Pinecone's `{code, message, details}` shape.
Tests script 403, 404, 429 (rate and monthly quota), 5xx and a dropped connection; a server that never answers stands
for the timeout. The fake does not cover sparse values, the 2 MB request limit or the control plane (creating an
index).

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key
```

## Example step

From `examples/pinecone-rag.json`:

```json
{
  "name": "store",
  "node": "pinecone/upsert@1",
  "inputs": {
    "namespace": "docs",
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
    "pinecone": "pinecone"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `pinecone/query@1`, `pinecone/upsert@1` (Plane CAT-15).
