# supabase

Reads and writes a Supabase project's tables through PostgREST, and uploads files to its Storage, over plain HTTP
(no SDK).

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `supabase/select@1` | `GET /rest/v1/<table>`: `{table, select?, filters?, order?, limit?}` → `{rows}`. `filters` are PostgREST's own `column=op.value` pairs (`"done=eq.false"`, `"id=in.(1,2)"`, `"or=(a.eq.1,b.eq.2)"`), each sent as its own query parameter, so the same column twice is a range | `supabase_not_found` (unknown table), `supabase_refused` (4xx: a filter or column PostgREST refuses, a wrong key), `supabase_rate_limited` (429), `supabase_unreachable` (no answer, a dropped connection, a 5xx) | none |
| `supabase/insert@1` | `POST /rest/v1/<table>`, one statement: `{table, rows, returning?}` → `{status: "inserted", count, rows?}`. `returning` asks for the rows as stored (`Prefer: return=representation`) | the four above; a duplicate key is `supabase_refused` and no row of the batch lands | `supabase.write` |
| `supabase/upsert@1` | `POST /rest/v1/<table>` with `Prefer: resolution=merge-duplicates`: `{table, rows, onConflict?, returning?}` → `{count, rows?}`. Rows whose `onConflict` columns (default the primary key) match are updated, the rest inserted | the four above; `onConflict` on columns with no unique constraint is `supabase_refused` | `supabase.write` |
| `supabase/storage-upload@1` | `POST /storage/v1/object/<bucket>/<path>`: `{bucket, path, content, encoding?: "text" \| "base64", contentType?, upsert?}` → `{status: "uploaded", bucket, path, id}` | `supabase_not_found` (unknown bucket), `supabase_refused` (an object already at the path without `upsert`, content that is not base64), `supabase_rate_limited`, `supabase_unreachable` | `supabase.storage.write` |

A row's columns are the app's own, so `rows` is the one part of an output whose shape the contract leaves open.

## Connection

`supabase`, provider `supabase`:

- `url`: the project URL, `https://<ref>.supabase.co` (a self-hosted Supabase, or the fake, in tests).
- `serviceKey`: the `service_role` key. It travels in the `apikey` and `Authorization: Bearer` headers and never
  appears in an error. It bypasses Row Level Security, so it stays on the server; an `anon` key works where the
  table's RLS policies allow.

```bash
blokctl connection add supabase --name supabase --field url=https://<ref>.supabase.co --field serviceKey=<service_role key>
```

## Writing twice

PostgREST and Storage take no idempotency key, so each write says what a replayed step (one whose run crashed or
timed out after it began, `ctx.stepStarts > 1`) does:

- **insert** acts only when `ctx.stepStarts` is 1. A replayed step inserts nothing and answers
  `{"status": "maybe_inserted"}`: rows without a key of their own would land twice. For a write that must land
  exactly once, give each row its key and use upsert.
- **upsert** is idempotent by nature: the same rows written again leave the same table, so it writes on every start.
- **storage-upload** with `upsert: true` overwrites the path with the same bytes on every start. Without `upsert`, a
  path holds one object, so a replayed step uploads again and, when the object is already there, answers
  `{"status": "maybe_uploaded"}` (its first try may have landed) instead of failing. On a first start an object
  already there is `supabase_refused`.

`supabase_unreachable` on a write also says the write may have landed.

Storage answers most failures with HTTP 400 and the real status in the body's `statusCode` (`"404"` Bucket not
found, `"409"` Duplicate); the node reads that status, and a plain HTTP 404 or 409 the same way.

## Use it

`examples/supabase-my-todos.json` is ejected as `workflows/v1/supabase-my-todos/supabase-my-todos.json`: `GET /todos`
lists the signed-in caller's open todos (`"owner=eq.${auth.subject}"`), rate limited, every error code given a
status. It passes `blokctl check`, and all four nodes ran end to end on `blokctl dev` against the fake.

## Fake and tests

`fake/server.ts` is a Supabase project on `kit/fake-http.ts`: PostgREST with a `todos` table (`id` primary key,
`title` not null) that filters (`eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `is`, `in`), orders, limits, inserts in one
statement and merges duplicates; Storage with an `avatars` bucket. A wrong key answers 401 `Invalid API key`, an
unknown table 404 `PGRST205`, a bad filter 400 `PGRST100`, an unknown column 400 `PGRST204`, a duplicate key 409
`23505`, `on_conflict` off a unique column 400 `42P10`; Storage answers an unknown bucket and a duplicate object the
way it does, HTTP 400 with `statusCode` 404 or 409. A test scripts 429, 5xx or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key, to bind as url and serviceKey
```
