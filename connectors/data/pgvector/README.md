# pgvector

Vector search in any Postgres that has the [pgvector](https://github.com/pgvector/pgvector) extension (Supabase, Neon,
RDS, your own), with Bun's built-in Postgres client: no package.

| Node | Implements | What it does | Errors | Effects |
|---|---|---|---|---|
| `pgvector/upsert@1` | `vector/upsert@1` | `{collection, items: [{id, vector, metadata?}]}` → `{upserted}`, all or nothing | the ones below | `pgvector.write` |
| `pgvector/query@1` | `vector/query@1` | `{collection, vector, topK, filter?, metric?}` → `{matches: [{id, score, metadata}]}`, best first | the ones below | none |
| `pgvector/delete@1` | | `{collection, ids \| filter}` → `{deleted}` | the ones below | `pgvector.delete` |

All three are safe to repeat: a replayed step ends in the same state.

- `invalid_input`: a vector of another size than the column, a name that is no table's name. `not_found`: no such table.
- `unauthorized`: a wrong user or password. `forbidden`: no right to the table. `conflict`: another constraint of yours.
- `timeout`: more than 30 s. `rate_limited` (retryable): too many connections. `upstream_unavailable` (retryable): no
  answer, a dropped connection, a server that is starting or stopping.

## The table

`collection` is a table (or `schema.table`) with these three columns; it may have others. 1536 is the size of the vectors
your embedding model makes (`openai/embed@1` with `text-embedding-3-small`).

```sql
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE docs (
  id text PRIMARY KEY,
  embedding vector(1536) NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX ON docs USING hnsw (embedding vector_cosine_ops);
CREATE INDEX ON docs USING gin (metadata jsonb_path_ops);
```

When the app's own database is a Postgres with pgvector, that SQL can be a migration
(`migrations/NNNN_docs.postgres.sql`) and the connection the same `DATABASE_URL`.

`metric` is `cosine` (default), `l2` or `inner_product`; make the index for the same one (`vector_l2_ops`,
`vector_ip_ops`), or Postgres reads the whole table. `score` is always higher for nearer: the cosine similarity, minus
the distance, or the inner product.

## Filter

Every key of `filter` must match the metadata: `{"owner": "ana"}` finds that value, or a list that holds it;
`{"owner": ["ana", "bia"]}` finds either. Always filter by who is asking when the table holds more than one person's
data. With pgvector 0.8 or later a filter that few rows pass is still answered in full: the index keeps looking
(`hnsw.iterative_scan`, which 0.8 leaves off and the node turns on). Before it, a filtered search may come back with fewer rows than there are.

## Connection

`pgvector`, provider `pgvector`:

- `url`: `postgres://user:password@host:5432/name?sslmode=require`. It never appears in an error. A pooler in
  transaction mode works (Supabase's port 6543, PgBouncer): no prepared statement is kept.

```bash
blokctl connection add pgvector --name pgvector --field url=<url>
```

## Steps

```json
{ "name": "kept", "node": "pgvector/upsert@1", "inputs": { "collection": "docs", "items": [{ "id": "${request.body.id}", "vector": "${embedded.vectors.0}", "metadata": { "owner": "${auth.subject}", "text": "${request.body.text}" } }] }, "connect": { "pgvector": "pgvector" } }
```

```json
{ "name": "found", "node": "pgvector/query@1", "inputs": { "collection": "docs", "vector": "${asked.vectors.0}", "topK": 5, "filter": { "owner": "${auth.subject}" } }, "connect": { "pgvector": "pgvector" } }
```

The recipe `rag` runs on it too: change its two `qdrant/...` steps to these.

## Use it

`examples/pgvector-search.json` is ejected as `workflows/v1/pgvector-search/pgvector-search.json`: `POST /pgvector/search`
finds the signed-in caller's rows nearest a vector, with every error code given a status.

## Fake and tests

`fake/server.ts` starts pgvector/pgvector:pg17 in Docker (`kit/docker.ts`) on a free port of 127.0.0.1, and removes
that one container at the end. The tests need Docker.

```bash
bun test             # from this folder
bun run fake         # the container alone: prints the url to bind; Ctrl-C removes it
```

## Changelog

- 0.1.0: first release.
