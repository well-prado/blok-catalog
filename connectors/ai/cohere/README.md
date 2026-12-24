# cohere

Reranks search results with [Cohere Rerank](https://docs.cohere.com/v2/reference/rerank) (API v2): after a vector
query (`qdrant/query@1`, `pinecone/query@1`) it puts the most relevant passages first.

| Node | What it does | Effects |
|---|---|---|
| `cohere/rerank@1` | `POST /v2/rerank`: `{model, query, documents, topN?, maxTokensPerDoc?}` → `{results: [{index, score}], usage: {searchUnits}}`, best first | `network.read` |

`index` is the document's position in `documents`; `score` is Cohere's `relevance_score`. The app names the model
(`rerank-v3.5`); there is no default.

Errors: `invalid_input` (refused before sending, or Cohere's 400/422), `unauthorized` (no `apiKey`, 401, or 498
invalid token), `forbidden` (403), `not_found` (404: an unknown model), `quota_exceeded` (402: the billing limit; not
retried), `rate_limited` (429, a trial key's 10 calls a minute included), `upstream_unavailable` (5xx, 499, a dropped
connection, nothing listening), `timeout` (30 s). The last three are retryable: a rerank changes nothing.

## Connection

`cohere`, provider `cohere`:

- `apiKey`: sent as a bearer token; masked if an error message ever echoes it.
- `apiBase` (optional): default `https://api.cohere.com`; the node adds `/v2/rerank`.

```bash
blokctl connection add cohere --name cohere --field apiKey=<key>
```

## Use it

`examples/cohere-rerank.json` is ejected as `workflows/v1/cohere-rerank/cohere-rerank.json`: `POST /cohere/rerank`
for a signed-in caller reranks the passages it sends for its question and answers the 3 best.

## Fake and tests

`fake/server.ts` is `/v2/rerank` on `kit/fake-http.ts`, in Cohere's response shape; its relevance is the share of the
query's words a document holds (the shape, not the model). A wrong key answers 401, an unknown model 404, an empty
query or list 400. Tests script 402, 403, 422, 429, 498, 5xx and a dropped connection; a server that never answers
stands for the timeout. The fake does not cover `relevant_spans` (Rerank v5) or `priority`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key
```

## Example step

From `examples/cohere-rerank.json`:

```json
{
  "name": "rank",
  "node": "cohere/rerank@1",
  "inputs": {
    "model": "rerank-v3.5",
    "query": "${request.body.question}",
    "documents": "${request.body.passages}",
    "topN": 3
  },
  "connect": {
    "cohere": "cohere"
  }
}
```

## Changelog

- 0.1.3: the effect is `network.read`: the call changes nothing outside, so `blokctl check` asks for no `undo`.
- 0.1.0 (2026-12-20): first version, with `cohere/rerank@1` (Plane CAT-15).
