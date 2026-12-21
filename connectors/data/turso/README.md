# turso

Run SQL on a [Turso](https://docs.turso.tech/sdk/http/reference) (libSQL) database over its HTTP API: one HTTPS
request per call (Hrana over HTTP, `POST /v2/pipeline`), no driver and no connection to hold, so it fits serverless and
scale-to-zero apps. For the app's own tables use the BLOK core's `db/query@1` and `db/write@1` (and `ctx.sql`); these
nodes are for a Turso database the app talks to as an outside service.

| Node | What it does | Effects |
|---|---|---|
| `turso/execute@1` | One statement: `{sql, args?}` → `{columns, rows, rowsAffected, lastInsertRowid?}` | `turso.write` |
| `turso/batch@1` | Several statements in one transaction: `{statements: [{sql, args?}]}` → `{results: [...]}`, one result each | `turso.write` |

`args` is a list for `?` / `?1` placeholders or an object for `:name`, `@name` or `$name` (a key without its prefix
gets `:`). Values are strings, numbers, booleans (stored as 1/0) or null; send JSON as a string. A row comes back as an
object keyed by column: an INTEGER is a number (its decimal string past 2^53), REAL a number, TEXT a string, a BLOB its
base64, NULL null. `lastInsertRowid` is a decimal string.

`turso/batch@1` sends one Hrana batch: `BEGIN`, each statement only when the one before it succeeded, `COMMIT`, and
`ROLLBACK` when anything failed, so either every statement lands or none does. A failing statement's error message
starts with its index (`statement 1: ...`, the first is 0).

Errors (the catalog's common codes): `invalid_input` (a SQL error in SQLite's words, an argument that is not a scalar, an
empty statement), `conflict` (a constraint violation: UNIQUE, FOREIGN KEY, NOT NULL, CHECK), `unauthorized` (401, or a
connection without `authToken` or a usable `url`), `forbidden` (403, or SQLite refusing a write on a read-only token),
`not_found` (404: no such database), `quota_exceeded` (writes blocked by the plan), `rate_limited` (429),
`upstream_unavailable` (a 5xx, `SQLITE_BUSY`, a dropped connection, nothing listening), `timeout` (no answer in 15 s).
`rate_limited` and `upstream_unavailable` are retryable; **`timeout` is not**, since a write may have landed. Turso takes
no idempotency key: make a write safe to repeat yourself (`INSERT ... ON CONFLICT DO NOTHING`, a natural key) when a
retried step must not insert twice.

## Connection

`turso`, provider `turso`:

- `url`: `libsql://<host>` or `https://<host>` (the database URL, from `turso db show <db> --url`); `libsql://` is
  called as `https://`, and `http://` stays for a local `sqld`.
- `authToken`: a database token (`turso db tokens create <db>`; secret), sent as `Authorization: Bearer`.
- `apiBase`: optional, the HTTP base to call instead of the one `url` gives (the tests point it at the fake).

```bash
blokctl connection add turso --name turso --field url=libsql://<db>-<org>.turso.io --field authToken=<token>
```

## Use it

`examples/turso-notes.json` is ejected as `workflows/v1/turso-notes/turso-notes.json`: `POST /notes` saves a note for
the signed-in caller and answers its id with their latest ten notes, in one transaction. It expects a `notes (id INTEGER
PRIMARY KEY, owner TEXT, body TEXT)` table in the Turso database.

## Fake and tests

`fake/server.ts` speaks Hrana over HTTP v2 on `kit/fake-http.ts` and runs the SQL on a real in-memory SQLite
(`bun:sqlite`), batches and their conditions included, so rows, rowids and constraint errors are SQLite's own. A test
scripts what it cannot do by itself: 403, 404, a blocked database, 429, a 5xx, a dropped connection; `timeout` is tested
with a fetch that throws a `TimeoutError`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token, to bind as apiBase and authToken
```

## Example step

From `examples/turso-notes.json`:

```json
{
  "name": "save",
  "node": "turso/batch@1",
  "inputs": {
    "statements": [
      { "sql": "INSERT INTO notes (owner, body) VALUES (:owner, :body)", "args": { "owner": "${auth.subject}", "body": "${request.body.body}" } },
      { "sql": "SELECT id, body FROM notes WHERE owner = ? ORDER BY id DESC LIMIT 10", "args": ["${auth.subject}"] }
    ]
  },
  "connect": { "turso": "turso" }
}
```

## Changelog

- 0.1.0 (2026-12-21): first version, with `turso/execute@1` and `turso/batch@1` (Plane CLOUD-172).
