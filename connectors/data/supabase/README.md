# supabase

Reads, writes, changes and deletes a Supabase project's rows through PostgREST, calls its Postgres and Edge functions, and
keeps files in its Storage, over plain HTTP (no SDK).

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `supabase/select@1` | `GET /rest/v1/<table>`: `{table, select?, filters?, order?, limit?}` → `{rows}`. `filters` are PostgREST's own `column=op.value` pairs (`"done=eq.false"`, `"id=in.(1,2)"`, `"or=(a.eq.1,b.eq.2)"`), each sent as its own query parameter, so the same column twice is a range | `invalid_input` (400/422: a filter or column PostgREST refuses), `unauthorized` (a wrong key), `forbidden` (403: RLS or a revoked grant), `not_found` (unknown table), `conflict` (409), `provider_rejected` (another 4xx), `rate_limited` (429), `upstream_unavailable` (no answer, a dropped connection, a 5xx) | none |
| `supabase/insert@1` | `POST /rest/v1/<table>`, one statement: `{table, rows, returning?}` → `{status: "inserted", count, rows?}`. `returning` asks for the rows as stored (`Prefer: return=representation`) | the eight above; a duplicate key is `conflict` (409, `23505`) and no row of the batch lands | `supabase.write` |
| `supabase/upsert@1` | `POST /rest/v1/<table>` with `Prefer: resolution=merge-duplicates`: `{table, rows, onConflict?, returning?}` → `{count, rows?}`. Rows whose `onConflict` columns (default the primary key) match are updated, the rest inserted | the eight above; `onConflict` on columns with no unique constraint is `invalid_input` | `supabase.write` |
| `supabase/storage-upload@1` | `POST /storage/v1/object/<bucket>/<path>`: `{bucket, path, content, encoding?: "text" \| "base64", contentType?, upsert?}` → `{status: "uploaded", bucket, path, id}` | the eight above: `not_found` (unknown bucket), `conflict` (an object already at the path without `upsert`), `invalid_input` (content that is not base64), … | `supabase.storage.write` |
| `supabase/update@1` | Changes the rows that match the filters. `{table, filters, values}` → `{rows}` | the common codes | `supabase.write` |
| `supabase/delete@1` | Deletes the rows that match the filters. `{table, filters}` → `{rows}` | the common codes | `supabase.delete` |
| `supabase/rpc@1` | Calls a Postgres function. `{function, args?, repeatable?}` → `{status, result?}` | the common codes | `supabase.write` |
| `supabase/invoke-function@1` | Calls an Edge Function with a JSON body. `{function, body?, repeatable?}` → `{status, result?}` | the common codes | `supabase.write` |
| `supabase/storage-download@1` | Downloads a file, 10 MB at most. `{bucket, path}` → `{contentBase64, contentType, size}` | the common codes | none |
| `supabase/storage-list@1` | Lists the files and folders inside a folder of a bucket. `{bucket, folder?, search?, limit?, offset?}` → `{files}` | the common codes | none |
| `supabase/storage-delete@1` | Deletes files from a bucket. Those that were not there are left out of the answer. `{bucket, paths}` → `{deleted}` | the common codes | `supabase.storage.delete` |
| `supabase/storage-signed-url@1` | Makes a link that opens a private file for a while. `{bucket, path, expiresIn}` → `{url}` | the common codes | none |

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
  already there is `conflict`.

`upstream_unavailable` on a write also says the write may have landed.

Errors are the catalog's common codes (STANDARD.md), the message in PostgREST's or Storage's words. Storage answers most failures with HTTP 400 and the real status in the body's `statusCode` (`"404"` Bucket not
found, `"409"` Duplicate); the node reads that status, and a plain HTTP 404 or 409 the same way.

## Steps

```json
{ "name": "todos", "node": "supabase/select@1", "inputs": { "table": "todos", "filters": ["owner=eq.${auth.subject}", "done=eq.false"], "order": "created_at.desc", "limit": 50 }, "connect": { "supabase": "supabase" } }
```

```json
{ "name": "add", "node": "supabase/insert@1", "inputs": { "table": "todos", "rows": [{ "owner": "${auth.subject}", "title": "${request.body.title}" }], "returning": true }, "connect": { "supabase": "supabase" } }
```

```json
{ "name": "save", "node": "supabase/upsert@1", "inputs": { "table": "profiles", "rows": [{ "id": "${auth.subject}", "name": "${request.body.name}" }], "onConflict": "id" }, "connect": { "supabase": "supabase" } }
```

```json
{ "name": "avatar", "node": "supabase/storage-upload@1", "inputs": { "bucket": "avatars", "path": "users/${auth.subject}/avatar.png", "content": "${request.body.image}", "encoding": "base64", "contentType": "image/png", "upsert": true }, "connect": { "supabase": "supabase" } }
```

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

## More steps

`update` and `delete` need at least one filter, so a forgotten one never touches a whole table. `rpc` and
`invoke-function` run code of yours that may not be safe to repeat: they run once unless `repeatable` says otherwise.

```json
{ "name": "update", "node": "supabase/update@1", "inputs": { "table": "leads", "filters": [ "id=eq.7", "stage=neq.won" ], "values": { "stage": "won" } }, "connect": { "supabase": "supabase" } }
```

```json
{ "name": "remove", "node": "supabase/delete@1", "inputs": { "table": "leads", "filters": [ "id=eq.7" ] }, "connect": { "supabase": "supabase" } }
```

```json
{ "name": "rpc", "node": "supabase/rpc@1", "inputs": { "function": "match_docs", "args": { "k": 3 } }, "connect": { "supabase": "supabase" } }
```

```json
{ "name": "invokeFunction", "node": "supabase/invoke-function@1", "inputs": { "function": "hello", "body": { "name": "Ada" } }, "connect": { "supabase": "supabase" } }
```

```json
{ "name": "storageDownload", "node": "supabase/storage-download@1", "inputs": { "bucket": "docs", "path": "a/b c.txt" }, "connect": { "supabase": "supabase" } }
```

```json
{ "name": "storageList", "node": "supabase/storage-list@1", "inputs": { "bucket": "docs", "folder": "a" }, "connect": { "supabase": "supabase" } }
```

```json
{ "name": "storageDelete", "node": "supabase/storage-delete@1", "inputs": { "bucket": "docs", "paths": [ "a/b.txt" ] }, "connect": { "supabase": "supabase" } }
```

```json
{ "name": "storageSignedUrl", "node": "supabase/storage-signed-url@1", "inputs": { "bucket": "docs", "path": "a.txt", "expiresIn": 60 }, "connect": { "supabase": "supabase" } }
```

## Changelog

- 0.3.0: `supabase/update@1`, `supabase/delete@1`, `supabase/rpc@1`, `supabase/invoke-function@1`, `supabase/storage-download@1`, `supabase/storage-list@1`, `supabase/storage-delete@1` and `supabase/storage-signed-url@1`.
- 0.2.0: catalog standard v1. Common error codes: `supabase_refused` is now `invalid_input`, `unauthorized`,
  `forbidden`, `conflict` or `provider_rejected` by HTTP status (a duplicate key is `conflict`);
  `supabase_not_found` is `not_found`, `supabase_rate_limited` is `rate_limited`, `supabase_unreachable` is
  `upstream_unavailable`. A `<node>.test.json` beside each contract.
- 0.1.0: first release.
