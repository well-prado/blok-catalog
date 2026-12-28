# rag

Questions answered from your users' own documents (retrieval-augmented generation). A signed-in user uploads a PDF, a
Word file (`.docx`), an OpenDocument text (`.odt`) or an RTF; its text is cut into overlapping chunks, each embedded with OpenAI and stored in Qdrant under its owner. A question is
embedded the same way, its five closest chunks are found among the asker's documents only, and Claude answers from
those excerpts, citing them; the route answers the reply and its sources. No node code: `document/extract-text@1` (a
single catalog node), `text/chunk@1`, `id/uuid@1`, `render/template@1`, `db/*`, and the openai (`embed`), qdrant
(`upsert`, `query`) and anthropic (`message`) connectors.

| Workflow | What it does |
|---|---|
| `POST /rag/documents` | `{title, contentBase64}` (a PDF, `.docx`, `.odt` or RTF, told apart by its bytes, 5 MB at most): extracts its text (422 for a file of another kind, one with a password, or a scan with no text layer), chunks it (about 400 tokens, 40 overlapping), indexes each chunk through `workflows/rag/index-chunk@1` (called as a step, once per chunk) and keeps the document; 201 `{documentId, title, pages, chunks, status: "ready"}`. 10 a minute per user |
| `workflows/rag/index-chunk@1` | No route: `openai/embed@1` of the chunk, then `qdrant/upsert@1` of the point `<document>:<chunk>` with `{documentId, owner, title, chunk, text}` as its payload |
| `POST /rag/ask` | `{question}`: embeds it, `qdrant/query@1` top 5 with `filter: {owner: <the caller>}`, renders `templates/rag-question.txt` with the excerpts and asks `anthropic/message@1` (`claude-opus-5-5`); 200 `{answer, stopReason, sources: [{id, score, metadata: {documentId, title, chunk, text, owner}}]}`. 30 a minute per user |
| `GET /rag/documents` | The caller's documents, newest first |

Both routes require a signed-in user, and each user only ever searches their own chunks: the owner filter is in the
query step, not in the prompt.

```bash
blokctl add recipe rag                  # adds the openai, qdrant and anthropic connectors
blokctl node add document/extract-text@1  # the extraction node is a single catalog node: the recipe needs it, add it too
bun install                             # the node adds the unpdf package to package.json
blokctl connection add openai --name openai --field apiKey=sk-...
blokctl connection add qdrant --name qdrant --field apiBase=https://<cluster>.cloud.qdrant.io:6333 --field apiKey=<key>
blokctl connection add anthropic --name anthropic --field apiKey=sk-ant-...
BLOK_PUBLIC_RAG_COLLECTION=docs blokctl dev --workers
```

**`document/extract-text@1` is not added by `blokctl add recipe`**: a recipe names connectors and blocks, and this node is
a single catalog node. Without `blokctl node add document/extract-text@1`, `blokctl check` refuses the ingest workflow.
It reads a PDF's text layer with pdf.js (`unpdf`); a scanned PDF has none (no OCR here). `pages` is null for a document
that does not say how many it has (an RTF), and kept as 1 in the table.

Create the Qdrant collection once, with the embedding model's size and a keyword index on `owner` (the nodes never
create one):

```bash
curl -X PUT "$QDRANT/collections/docs" -H "api-key: $KEY" -H 'content-type: application/json' \
  -d '{"vectors": {"size": 1536, "distance": "Cosine"}}'
curl -X PUT "$QDRANT/collections/docs/index" -H "api-key: $KEY" -H 'content-type: application/json' \
  -d '{"field_name": "owner", "field_schema": "keyword"}'
```

How it behaves under failure: the ingest is a durable run. A 429 or an outage of OpenAI or Qdrant retries it in the
background (`serve --workers`; the route answers `202 {"status": "retrying", "runId"}` and the document shows
`indexing` until it is `ready`), the chunks already done come from the run's journal, and a retried upsert writes
the same point id. A question reads only, so a failure is answered at once (503 for an outage or a 429, 502 for a
refused key).

## Things to change

- **Models.** `text-embedding-3-small` (1536 dimensions) in `index-chunk` and `ask`: both must use the same model,
  and the collection its size. Voyage serves the same way: `voyage/embed@1` implements the same `llm/embed@1`
  interface (`blokctl add connector voyage`, change the two embed steps, passing `inputs: ["..."]`). The answer is `claude-opus-5-5`;
  `openai/chat@1` implements the same `llm/chat@1` interface (it takes `temperature`, which Claude's node does not).
- **Pinecone instead of Qdrant.** `pinecone/upsert@1` and `pinecone/query@1` implement the same `vector/upsert@1` and
  `vector/query@1` interfaces: change the two steps' `node` and `connect`, and `collection` to `namespace` (the
  index is the connection's).
- **Chunk size.** `maxTokens: 400, overlap: 40` in the ingest's `parts` step; `topK: 5` in `ask`. Bigger chunks keep
  more context per source and fit fewer in the prompt.
- **One embed call per chunk.** Each chunk is embedded in its own call (the `each` over the child workflow), which
  costs one request per chunk; a 300-chunk manual makes 300 calls, retried one by one on a 429.
- **Reranking.** Add `cohere/rerank@1` or `voyage/rerank@1` between `found` and `prompt` with a larger `topK`.
- **Deleting a document** is not here: delete its points by the `documentId` payload in Qdrant, then the row.

Tested by `tests/rag.test.ts` against the openai, qdrant and anthropic fakes (the files made in the test, the node
added with `blokctl node add` as the setup says): a PDF indexed as one point under its owner and a question answered
from it with its source; a Word file read the same way; a long PDF making several chunks, one point each; another user's documents never found;
no sign-in, or a file of another kind, indexing nothing; the question route's rate limit; and a Qdrant outage
retried until the document is ready.

## Upgrading from 1.0.0

1.0.0 read PDFs only. Add the node (`blokctl node add document/extract-text@1`, then `bun install`) and take the new
`ingest.json` and `queries/rag/add.sql`; the table does not change. `pdf/extract-text@1` can go if nothing else in your app uses it.
