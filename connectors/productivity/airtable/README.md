# airtable

Lists, reads, creates, upserts and deletes records in Airtable tables, and reads their bases and fields, through the Airtable Web API.

| Node | What it does | Effects |
|---|---|---|
| `airtable/list-records@1` | `GET /v0/{baseId}/{table}`: `{baseId, table, filterByFormula?, view?, pageSize?, offset?}` → `{records: [{id, createdTime, fields}], offset}` (`offset` null on the last page) | none |
| `airtable/create-records@1` | `POST /v0/{baseId}/{table}`, 1 to 10 records: `{baseId, table, records: [{fields}], typecast?}` → `{status: "created", records}` | `airtable.write` |
| `airtable/update-records@1` | `PATCH /v0/{baseId}/{table}`, 1 to 10 records, by `id` or upserted on `fieldsToMergeOn` (`performUpsert`): → `{records, createdRecords, updatedRecords}` | `airtable.write` |
| `airtable/get-record@1` | Reads one record. `{baseId, table, recordId}` → `{id, createdTime, fields}` | none |
| `airtable/delete-records@1` | Deletes up to 10 records. When one is not there, Airtable deletes none and says so. `{baseId, table, recordIds}` → `{deletedIds}` | `airtable.delete` |
| `airtable/list-bases@1` | Lists the bases the token can see. `{offset?}` → `{bases, offset}` | none |
| `airtable/get-schema@1` | Lists a base's tables, with their fields and views. `{baseId}` → `{tables}` | none |
| `airtable/listen@1` | Runs a workflow for each new record of an Airtable table, or each change of one. The `source` of a `stream` trigger. | `stream.source` |

Errors, the same on every node, are the catalog's common codes (STANDARD.md), the message in Airtable's words:
`invalid_input` (400, 422: an unknown field, a bad formula, a missing id, two records matching the merge fields),
`unauthorized` (401), `forbidden` (another 403), `not_found` (404, or Airtable's 403
`INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND` for an unknown base or table), `conflict` (409), `provider_rejected` (any
other 4xx), `rate_limited` (429: Airtable asks for 30 s), `upstream_unavailable` (no answer, a dropped connection, a
5xx).

## Connection

`airtable`, provider `airtable`:

- `token`: a personal access token (or OAuth token) with `data.records:read` and `data.records:write`. It travels only
  in the `Authorization` header and never appears in an error.
- `apiBase` (optional): default `https://api.airtable.com`; the tests point it at the fake.

```bash
blokctl connection add airtable --name airtable --field token=<personal access token>
```

## Writing twice

Airtable takes no idempotency key. So `create-records` creates only when `ctx.stepStarts` is 1; a step that has started
before answers `{"status": "maybe_created"}`, and `upstream_unavailable` says the records may have been created. For a
write that may repeat, use `update-records` with `fieldsToMergeOn` (e.g. `["Email"]`): Airtable updates the record whose
merge fields match and creates one only when none does, so a replay writes the same row again. On a replay after a lost
answer, the record created the first time shows under `updatedRecords`.

## Steps

```json
{ "name": "contacts", "node": "airtable/list-records@1", "inputs": { "baseId": "appXXXXXXXXXXXXXX", "table": "Contacts", "filterByFormula": "{Status} = 'Active'", "pageSize": 50 }, "connect": { "airtable": "airtable" } }
```

```json
{ "name": "add", "node": "airtable/create-records@1", "inputs": { "baseId": "appXXXXXXXXXXXXXX", "table": "Contacts", "records": [{ "fields": { "Email": "${request.body.email}" } }], "typecast": true }, "connect": { "airtable": "airtable" } }
```

```json
{ "name": "save", "node": "airtable/update-records@1", "inputs": { "baseId": "appXXXXXXXXXXXXXX", "table": "Contacts", "records": [{ "fields": { "Email": "${request.body.email}", "Name": "${request.body.name}" } }], "fieldsToMergeOn": ["Email"] }, "connect": { "airtable": "airtable" } }
```

## Use it

`examples/airtable-contact.json` is ejected as `workflows/v1/airtable-contact/airtable-contact.json`: `POST
/airtable/contacts` upserts a row by `Email` for a signed-in caller. Set `baseId` and `table` to yours. It passes
`blokctl check`.

## Fake and tests

`fake/server.ts` is one table (`Name`, `Email`, `Score`) on `kit/fake-http.ts`: a wrong token answers 401
`AUTHENTICATION_REQUIRED`, an unknown base or table 403 `INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND`, an unknown record id
404, an unknown field, view or offset, more than 10 records or a missing id 422; `fake.limit()` answers the next request
429 `RATE_LIMIT_REACHED`; a test scripts 5xx or a dropped connection. It reads only `{Field} = 'value'` formulas.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, token, base and table
```

## More steps

`list-bases` and `get-schema` need the scope `schema.bases:read` on the token.

```json
{ "name": "getRecord", "node": "airtable/get-record@1", "inputs": { "baseId": "app1", "table": "Leads", "recordId": "rec1" }, "connect": { "airtable": "airtable" } }
```

```json
{ "name": "deleteRecords", "node": "airtable/delete-records@1", "inputs": { "baseId": "app1", "table": "Leads", "recordIds": [ "rec1", "rec2" ] }, "connect": { "airtable": "airtable" } }
```

```json
{ "name": "listBases", "node": "airtable/list-bases@1", "inputs": {}, "connect": { "airtable": "airtable" } }
```

```json
{ "name": "getSchema", "node": "airtable/get-schema@1", "inputs": { "baseId": "app1" }, "connect": { "airtable": "airtable" } }
```

## A workflow for each new item

Each look says when the next one is (`nextAt`), and from BLOK 3.0.0-beta.43 the app may sleep until then. An older BLOK keeps it running.
When the service says it was asked too often, the next look waits as long as it asked. A changed input starts from now again.

### `airtable/listen@1`

Runs a workflow for each new record of an Airtable table, or each change of one. It is the `source` of a `stream` trigger, run with `serve --workers` or `dev --workers`:

```json
{"trigger": {"stream": {"name": "airtable-records", "group": "app", "maxAttempts": 10, "source": {"node": "airtable/listen@1", "inputs": {"baseId": "app1", "table": "Contacts"}, "connect": {"airtable": "airtable"}}}}}
```

`${request.body}` is {id, createdTime, fields}. The first time it starts from now, and a crash loses and repeats none. Needs BLOK 3.0.0-beta.27. Each look is at least one API call. Airtable's Free plan has 1,000 a month (`everySeconds` of 3600 uses 744) and Team 100,000 (a minute uses 44,640).

## Changelog

- 0.5.0: a source says when it looks next (`nextAt`), so that an app on BLOK 3.0.0-beta.43 may sleep until then (Plane CAT-115).
- 0.4.0: `airtable/listen@1`: a workflow for each new item (Plane CAT-100).
- 0.3.0: `airtable/get-record@1`, `airtable/delete-records@1`, `airtable/list-bases@1` and `airtable/get-schema@1`.
- 0.2.0: catalog standard v1. Common error codes: `airtable_refused` is now `invalid_input`, `forbidden`,
  `conflict` or `provider_rejected` by HTTP status; `airtable_unauthorized`, `airtable_not_found`,
  `airtable_rate_limited` and `airtable_unreachable` are `unauthorized`, `not_found`, `rate_limited` and
  `upstream_unavailable`. A `<node>.test.json` beside each contract.
- 0.1.0: first release.
