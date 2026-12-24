# mongodb

Finds, counts, aggregates, inserts, updates and deletes documents in a MongoDB database with the official `mongodb` driver (7.10.1).

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `mongodb/find@1` | `find`: `{collection, filter?, projection?, sort?, limit?}` → `{docs}`, at most `limit` (default 100, at most 1000) | `invalid_input`, `unauthorized`, `forbidden`, `upstream_unavailable` | none |
| `mongodb/insert-one@1` | `insertOne`: `{collection, document, idempotent?}` → `{status: "inserted", insertedId}` or `{status: "maybe_inserted"}` | `invalid_input`, `unauthorized`, `forbidden`, `conflict`, `upstream_unavailable` | `mongodb.write` |
| `mongodb/update-one@1` | `updateOne`: `{collection, filter, update, upsert?}` → `{status: "applied", matched, modified, upsertedId?}` or `{status: "maybe_applied"}` | `invalid_input`, `unauthorized`, `forbidden`, `conflict`, `upstream_unavailable` | `mongodb.write` |
| `mongodb/delete-documents@1` | `deleteMany`, or `deleteOne` with `onlyFirst`: `{collection, filter, onlyFirst?, everything?}` → `{deleted}` | `invalid_input`, `unauthorized`, `forbidden`, `upstream_unavailable` | `mongodb.delete` |
| `mongodb/count-documents@1` | `countDocuments`: `{collection, filter?}` → `{count}` | `invalid_input`, `unauthorized`, `forbidden`, `upstream_unavailable` | none |
| `mongodb/aggregate@1` | `aggregate`, reading only: `{collection, pipeline, limit?}` → `{docs}` | `invalid_input`, `unauthorized`, `forbidden`, `upstream_unavailable` | none |

Errors are the catalog's common codes (STANDARD.md), the message in MongoDB's words:

- `conflict`: a unique index (MongoDB error 11000, a duplicate key), named in MongoDB's message.
- `unauthorized`: a wrong user or password (error 18). `forbidden`: the user may not do this (error 13).
- `invalid_input`: MongoDB refused the request: a document the collection's validator rejects, an unknown operator,
  an update without operators, `$inc` on a string, Extended JSON it cannot read.
- `upstream_unavailable` (retryable): no server answered within 5 s, the connection dropped, or the server is failing
  over or shutting down. A write that failed this way may still have happened.

## Steps

```json
{ "name": "notes", "node": "mongodb/find@1", "inputs": { "collection": "notes", "filter": { "owner": "${auth.subject}" }, "sort": { "createdAt": -1 }, "limit": 20 }, "connect": { "mongodb": "mongodb" } }
```

```json
{ "name": "save", "node": "mongodb/insert-one@1", "inputs": { "collection": "notes", "document": { "owner": "${auth.subject}", "text": "${request.body.text}" }, "idempotent": true }, "connect": { "mongodb": "mongodb" } }
```

```json
{ "name": "seen", "node": "mongodb/update-one@1", "inputs": { "collection": "notes", "filter": { "_id": "${request.body.id}" }, "update": { "$inc": { "views": 1 } } }, "connect": { "mongodb": "mongodb" } }
```

```json
{ "name": "perOwner", "node": "mongodb/aggregate@1", "inputs": { "collection": "notes", "pipeline": [{ "$group": { "_id": "$owner", "notes": { "$sum": 1 } } }] }, "connect": { "mongodb": "mongodb" } }
```

`delete-documents` refuses an empty filter unless `everything` is true, so a filter built from a value that came
empty does not empty the collection. With `onlyFirst`, a step that has started before deletes nothing more.

## Extended JSON

Filters, projections, sorts, documents and updates are [MongoDB Extended JSON](https://www.mongodb.com/docs/manual/reference/mongodb-extended-json/):
`{"_id": {"$oid": "65a1..."}}` matches an ObjectId and `{"$date": "2026-01-01T00:00:00Z"}` is a date. Documents and
ids come back in relaxed Extended JSON, so an id from one node goes straight into another node's filter.

Build a filter field by field from the request (`{"owner": "${auth.subject}"}`); never pass a request body whole as a
filter or update, or a caller chooses its operators.

## Connection

`mongodb`, provider `mongodb`:

- `uri`: a `mongodb://` or `mongodb+srv://` connection string with its user and password. It never appears in an
  error; a string the driver cannot read is a configuration error (an unexpected 500) that does not quote it.
- `database`: the database the nodes work in.

A `serverSelectionTimeoutMS` in the connection string replaces the nodes' 5 s wait for a server.

```bash
blokctl connection add mongodb --name mongodb --field uri=<connection string> --field database=<name>
```

Each Bun worker keeps one client per connection string and shares its pool across the requests it runs. The app
installs the driver: `bun add mongodb@7.10.1`.

## Writing twice

MongoDB takes no idempotency key, so:

- `insert-one` with `"idempotent": true` and no `_id` in the document uses `ctx.stepKey` as the `_id`. `_id` is
  unique, so a replayed step finds the document its earlier start inserted and answers `inserted` with the same id,
  inserting nothing twice. Outside a run (no step key) it is an ordinary insert.
- Otherwise (`idempotent` off, or the document brings its own `_id`) `insert-one` inserts only when `ctx.stepStarts`
  is 1; a step that has started before inserts nothing and answers `{"status": "maybe_inserted"}`.
- `update-one` updates only when `ctx.stepStarts` is 1: an `$inc` or `$push` is not safe to repeat. A step that has
  started before changes nothing and answers `{"status": "maybe_applied"}`: read the document with `find` to see where
  it stands.

## Use it

`examples/mongodb-notes.json` is ejected as `workflows/v1/mongodb-notes/mongodb-notes.json`: `POST /notes` for a
signed-in caller saves `{owner, text}` with `idempotent: true`, every error code given a status. It passes
`blokctl check`, and it ran under `blokctl dev` against the container below.

## Fake and tests

MongoDB speaks its own wire protocol, not HTTP, so `fake/server.ts` is not on `kit/fake-http.ts`: it starts a real
`mongo:7` in Docker with auth on, named `blokcat-mongo-<random>`, on a random port of 127.0.0.1, and removes that one
container when the tests end. The tests need Docker.

```bash
bun test             # from this folder: one container for the whole file
bun run fake         # the container alone: prints the uri and database to bind; Ctrl-C removes it
```

## Changelog

- 0.3.0: `mongodb/delete-documents@1`, `mongodb/count-documents@1` and `mongodb/aggregate@1`.
- 0.2.0: catalog standard v1. Common error codes: `mongodb_duplicate_key` is now `conflict`, `mongodb_refused` is
  `invalid_input`, `unauthorized` or `forbidden`, `mongodb_unreachable` is `upstream_unavailable`. A client that found
  no server is dropped, so the next call connects again (it used to answer "Topology is closed" for the worker's
  life). A `serverSelectionTimeoutMS` in the connection string is honoured. A `<node>.test.json` beside each contract.
- 0.1.0: first release.
