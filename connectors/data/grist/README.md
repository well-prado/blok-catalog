# grist

Read, add, update and delete the records of Grist tables, and query them with SQL.

| Node | What it does | Effects |
|---|---|---|
| `grist/list-records@1` | Lists a table's records. `{docId, table, filter?, sort?, limit?}` → `{records}` | none |
| `grist/upsert-records@1` | Adds records, or updates the ones whose key columns are equal; repeating it changes nothing. `{docId, table, records, onlyUpdate?, onlyAdd?}` → `{saved}` | `grist.write` |
| `grist/add-records@1` | Adds records. `{docId, table, records}` → `{status, ids?}` | `grist.write` |
| `grist/query@1` | Runs a SELECT over a document's tables. `{docId, sql, args?, timeoutMs?}` → `{rows}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Grist's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`grist`, provider `grist`:

- `url`: The server: https://docs.getgrist.com, https://<team>.getgrist.com or your own.
- `apiKey`: The API key from Profile Settings (secret).

```bash
blokctl connection add grist --name grist --field url=<url> --field apiKey=<apiKey>
```

## Writing twice

Grist takes no idempotency key. So `add-records` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "listRecords", "node": "grist/list-records@1", "inputs": { "docId": "d1", "table": "Pets", "filter": { "pet": [ "cat" ] }, "sort": "-age" }, "connect": { "grist": "grist" } }
```

```json
{ "name": "upsertRecords", "node": "grist/upsert-records@1", "inputs": { "docId": "d1", "table": "Pets", "records": [ { "key": { "name": "Tom" }, "fields": { "age": 4 } } ] }, "connect": { "grist": "grist" } }
```

```json
{ "name": "addRecords", "node": "grist/add-records@1", "inputs": { "docId": "d1", "table": "Pets", "records": [ { "name": "Tom", "age": 3 } ] }, "connect": { "grist": "grist" } }
```

```json
{ "name": "query", "node": "grist/query@1", "inputs": { "docId": "d1", "sql": "select name from Pets where age > ?", "args": [ 2 ] }, "connect": { "grist": "grist" } }
```

## Use it

`examples/grist-list-records.json` is ejected as `workflows/v1/grist-list-records/grist-list-records.json`: `POST /grist/list-records` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://support.getgrist.com/api/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
