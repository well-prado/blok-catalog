# voyage

Embeds texts and reranks search results with [Voyage AI](https://docs.voyageai.com): the embedding and the rerank
step of RAG, beside a vector store (`qdrant/*`, `pinecone/*`).

| Node | Implements | What it does | Effects |
|---|---|---|---|
| `voyage/embed@1` | `llm/embed@1` | `POST /v1/embeddings`: `{model, inputs, dimensions?, inputType?, truncation?}` → `{vectors, usage: {inputTokens}}`, one vector per input in order | `network.read` |
| `voyage/rerank@1` | | `POST /v1/rerank`: `{model, query, documents, topN?, truncation?}` → `{results: [{index, score}], usage: {inputTokens}}`, best first | `network.read` |

`inputType`: `document` for chunks you store, `query` for the question you search with (Voyage adds its retrieval
prompt); none embeds the text as is. `dimensions` is Voyage's `output_dimension` (256, 512, 1024 or 2048 on models
that take it). The app names the model (`voyage-3.5`, `rerank-2.5`); there is no default.

Errors (both): `invalid_input` (refused before sending, or Voyage's other 4xx: an unknown model, a text over the
context with `truncation: false`), `unauthorized` (no `apiKey`, or 401), `forbidden` (403), `rate_limited` (429),
`upstream_unavailable` (5xx, a dropped connection, nothing listening), `timeout` (30 s). The last three are
retryable: neither node changes anything.

## Connection

`voyage`, provider `voyage`:

- `apiKey`: sent as a bearer token; masked if an error message ever echoes it.
- `apiBase` (optional): default `https://api.voyageai.com`; the nodes add `/v1/embeddings` and `/v1/rerank`.

```bash
blokctl connection add voyage --name voyage --field apiKey=<key>
```

## Use it

`examples/voyage-embed-rerank.json` is ejected as `workflows/v1/voyage-embed-rerank/voyage-embed-rerank.json`:
`POST /voyage/rank` for a signed-in caller embeds its chunks as documents and reranks them for its question.

## Fake and tests

`fake/server.ts` is `/v1/embeddings` and `/v1/rerank` on `kit/fake-http.ts`, in Voyage's response shape: a vector is
a hash of the text and its input type (4 numbers unless `output_dimension`), a relevance the share of the query's
words a document holds. A wrong key answers 401, an unknown model 400. Tests script 403, 429, 5xx and a dropped
connection; a server that never answers stands for the timeout. The fake does not cover `output_dtype` other than
float, `encoding_format: base64`, or the contextualized and multimodal endpoints.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key
```

## Example step

From `examples/voyage-embed-rerank.json`:

```json
{
  "name": "embed",
  "node": "voyage/embed@1",
  "inputs": {
    "model": "voyage-3.5",
    "inputs": "${request.body.chunks}",
    "inputType": "document"
  },
  "connect": {
    "voyage": "voyage"
  }
}
```

## Changelog

- 0.1.3: the effect is `network.read`: the call changes nothing outside, so `blokctl check` asks for no `undo`.
- 0.1.0 (2026-12-20): first version, with `voyage/embed@1`, `voyage/rerank@1` (Plane CAT-15).
