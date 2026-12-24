# servicenow

Create, update and query records of any ServiceNow table (incidents, requests, users) through the Table API.

| Node | What it does | Effects |
|---|---|---|
| `servicenow/create-record@1` | Creates a record in a table (incident by default). `{table?, fields}` → `{status, id?, number?}` | `servicenow.write` |
| `servicenow/update-record@1` | Changes a record's columns by sys_id. Repeating it writes the same values again. `{table?, id, fields}` → `{id}` | `servicenow.write` |
| `servicenow/query-records@1` | Reads a table's records that match an encoded query. `{table?, query?, fields?, limit?, offset?}` → `{records, total}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in ServiceNow's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`servicenow`, provider `servicenow`:

- `instanceUrl`: Your instance's URL, https://<instance>.service-now.com.
- `user`: A user with the table's roles.
- `password`: Its password (secret).

```bash
blokctl connection add servicenow --name servicenow --field instanceUrl=<instanceUrl> --field user=<user> --field password=<password>
```

## Writing twice

ServiceNow takes no idempotency key. So `create-record` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createRecord", "node": "servicenow/create-record@1", "inputs": { "fields": { "short_description": "Printer down", "urgency": "2" } }, "connect": { "servicenow": "servicenow" } }
```

```json
{ "name": "updateRecord", "node": "servicenow/update-record@1", "inputs": { "id": "9d38", "fields": { "state": "6" } }, "connect": { "servicenow": "servicenow" } }
```

```json
{ "name": "queryRecords", "node": "servicenow/query-records@1", "inputs": { "query": "active=true", "fields": [ "number" ], "limit": 1 }, "connect": { "servicenow": "servicenow" } }
```

## Use it

`examples/servicenow-create-record.json` is ejected as `workflows/v1/servicenow-create-record/servicenow-create-record.json`: `POST /servicenow/create-record` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://www.servicenow.com/docs/bundle/api-reference/page/integrate/inbound-rest/concept/c_TableAPI.html) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
