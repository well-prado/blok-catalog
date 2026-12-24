# nocodb

List, create, update and upsert records of a NocoDB table through the Data API v3, in the cloud or self-hosted.

| Node | What it does | Effects |
|---|---|---|
| `nocodb/list-records@1` | Lists a table's records, a page at a time. `{baseId, tableId, where?, fields?, sort?, page?, pageSize?}` → `{records, more}` | none |
| `nocodb/create-records@1` | Creates up to 10 records. `{baseId, tableId, records}` → `{records}` | `nocodb.write` |
| `nocodb/update-records@1` | Changes up to 10 records by id. Repeating it writes the same values again. `{baseId, tableId, records}` → `{records}` | `nocodb.write` |
| `nocodb/upsert-records@1` | Creates up to 10 records, or updates the ones whose merge fields match. `{baseId, tableId, records, mergeOn}` → `{records}` | `nocodb.write` |

Errors are the catalog's common codes (STANDARD.md), the message in NocoDB's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`nocodb`, provider `nocodb`:

- `token`: An API token (secret).
- `apiBase`: Optional. Your NocoDB's URL; default https://app.nocodb.com.

```bash
blokctl connection add nocodb --name nocodb --field token=<token>
```

## Writing twice

`create-records` sends `ctx.stepKey` as `Idempotency-Key`. A self-hosted NocoDB too old to know the header ignores it: there,
use `upsert-records`, which finds the record by its merge fields and so never writes one twice.

## Steps

```json
{ "name": "listRecords", "node": "nocodb/list-records@1", "inputs": { "baseId": "b1", "tableId": "t1", "where": "(Name,eq,Ada)" }, "connect": { "nocodb": "nocodb" } }
```

```json
{ "name": "createRecords", "node": "nocodb/create-records@1", "inputs": { "baseId": "b1", "tableId": "t1", "records": [ { "Name": "Ada" } ] }, "connect": { "nocodb": "nocodb" } }
```

```json
{ "name": "updateRecords", "node": "nocodb/update-records@1", "inputs": { "baseId": "b1", "tableId": "t1", "records": [ { "id": "1", "fields": { "Name": "Ada" } } ] }, "connect": { "nocodb": "nocodb" } }
```

```json
{ "name": "upsertRecords", "node": "nocodb/upsert-records@1", "inputs": { "baseId": "b1", "tableId": "t1", "records": [ { "Name": "Ada" } ], "mergeOn": [ "Name" ] }, "connect": { "nocodb": "nocodb" } }
```

## Use it

`examples/nocodb-list-records.json` is ejected as `workflows/v1/nocodb-list-records/nocodb-list-records.json`: `POST /nocodb/list-records` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://nocodb.com/apis/v3/data) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.2: the contracts say that a field the table does not have is ignored (CAT-59).
- 0.1.0: first release.
