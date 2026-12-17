# mongodb

Finds, inserts and updates documents in a MongoDB database with the official `mongodb` driver (7.10.1).

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `mongodb/find@1` | `find`: `{collection, filter?, projection?, sort?, limit?}` → `{docs}`, at most `limit` (default 100, at most 1000) | `mongodb_refused`, `mongodb_unreachable` | none |
| `mongodb/insert-one@1` | `insertOne`: `{collection, document, idempotent?}` → `{status: "inserted", insertedId}` or `{status: "maybe_inserted"}` | `mongodb_duplicate_key`, `mongodb_refused`, `mongodb_unreachable` | `mongodb.write` |
| `mongodb/update-one@1` | `updateOne`: `{collection, filter, update, upsert?}` → `{status: "applied", matched, modified, upsertedId?}` or `{status: "maybe_applied"}` | `mongodb_duplicate_key`, `mongodb_refused`, `mongodb_unreachable` | `mongodb.write` |

- `mongodb_duplicate_key`: a unique index (MongoDB error 11000), named in MongoDB's message.
- `mongodb_refused`: MongoDB said no: a wrong user or password, a document the collection's validator rejects, an
  unknown operator, an update without operators, Extended JSON it cannot read.
- `mongodb_unreachable`: no server answered within 5 s, the connection dropped, or the server is failing over or
  shutting down. A write that failed this way may still have happened.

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
