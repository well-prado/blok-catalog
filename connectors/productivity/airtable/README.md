# airtable

Lists, creates and upserts records in Airtable tables through the Airtable Web API.

| Node | What it does | Effects |
|---|---|---|
| `airtable/list-records@1` | `GET /v0/{baseId}/{table}`: `{baseId, table, filterByFormula?, view?, pageSize?, offset?}` → `{records: [{id, createdTime, fields}], offset}` (`offset` null on the last page) | none |
| `airtable/create-records@1` | `POST /v0/{baseId}/{table}`, 1 to 10 records: `{baseId, table, records: [{fields}], typecast?}` → `{status: "created", records}` | `airtable.write` |
| `airtable/update-records@1` | `PATCH /v0/{baseId}/{table}`, 1 to 10 records, by `id` or upserted on `fieldsToMergeOn` (`performUpsert`): → `{records, createdRecords, updatedRecords}` | `airtable.write` |

Errors, the same on every node: `airtable_unauthorized` (401), `airtable_not_found` (404, or Airtable's 403
`INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND` for an unknown base or table), `airtable_refused` (422: an unknown field, a bad
formula, a missing id, two records matching the merge fields; other 4xx), `airtable_rate_limited` (429: Airtable asks
for 30 s), `airtable_unreachable` (no answer, a dropped connection, a 5xx).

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
before answers `{"status": "maybe_created"}`, and `airtable_unreachable` says the records may have been created. For a
write that may repeat, use `update-records` with `fieldsToMergeOn` (e.g. `["Email"]`): Airtable updates the record whose
merge fields match and creates one only when none does, so a replay writes the same row again. On a replay after a lost
answer, the record created the first time shows under `updatedRecords`.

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
