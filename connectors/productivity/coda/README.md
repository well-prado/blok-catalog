# coda

Read, add, update and delete the rows of Coda tables.

| Node | What it does | Effects |
|---|---|---|
| `coda/list-rows@1` | Lists a table's rows, with their values by column name, a page at a time. `{docId, table, query?, limit?, cursor?}` → `{rows, cursor}` | none |
| `coda/upsert-rows@1` | Adds rows, or updates the ones whose key columns are equal; repeating it changes nothing. `{docId, table, rows, keyColumns}` → `{requestId, addedRowIds}` | `coda.write` |
| `coda/delete-row@1` | Deletes a row. `{docId, table, rowId}` → `{requestId}` | `coda.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Coda's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`coda`, provider `coda`:

- `apiKey`: An API token (secret): Account settings.
- `apiBase`: Optional. Default https://coda.io/apis/v1; Coda's reference now also gives https://docs.superhuman.com/apis/v1.

```bash
blokctl connection add coda --name coda --field apiKey=<apiKey>
```

Coda queues a write and applies it some seconds later: a read right after may not show it yet.

## Steps

```json
{ "name": "listRows", "node": "coda/list-rows@1", "inputs": { "docId": "d1", "table": "Tasks", "query": "\"Status\":\"Open\"" }, "connect": { "coda": "coda" } }
```

```json
{ "name": "upsertRows", "node": "coda/upsert-rows@1", "inputs": { "docId": "d1", "table": "Tasks", "rows": [ { "Name": "Write", "Status": "Done" } ], "keyColumns": [ "Name" ] }, "connect": { "coda": "coda" } }
```

```json
{ "name": "deleteRow", "node": "coda/delete-row@1", "inputs": { "docId": "d1", "table": "Tasks", "rowId": "i-1" }, "connect": { "coda": "coda" } }
```

## Use it

`examples/coda-list-rows.json` is ejected as `workflows/v1/coda-list-rows/coda-list-rows.json`: `POST /coda/list-rows` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://coda.io/developers/apis/v1) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
