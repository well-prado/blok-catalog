# odoo

Create, update and search records of any Odoo model through the JSON-2 API of Odoo 19 and later.

| Node | What it does | Effects |
|---|---|---|
| `odoo/create-records@1` | Creates records of a model. `{model, records}` → `{status, ids?}` | `odoo.write` |
| `odoo/update-records@1` | Writes the same values on records by id. Repeating it writes them again. `{model, ids, values}` → `{ids}` | `odoo.write` |
| `odoo/search-records@1` | Finds a model's records by an Odoo domain and reads their fields. `{model, domain?, fields, limit?, offset?, order?}` → `{records}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Odoo's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`odoo`, provider `odoo`:

- `url`: Your Odoo's URL (Odoo 19 or later).
- `apiKey`: An API key of the user the calls act as (secret).
- `database`: The database's name, when the server holds more than one.

```bash
blokctl connection add odoo --name odoo --field url=<url> --field apiKey=<apiKey>
```

The JSON-2 API replaces XML-RPC and JSON-RPC, which Odoo is retiring; an Odoo older than 19 does not have it.

## Writing twice

Odoo takes no idempotency key. So `create-records` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createRecords", "node": "odoo/create-records@1", "inputs": { "model": "crm.lead", "records": [ { "name": "Site", "email_from": "ada@example.com" } ] }, "connect": { "odoo": "odoo" } }
```

```json
{ "name": "updateRecords", "node": "odoo/update-records@1", "inputs": { "model": "crm.lead", "ids": [ 25 ], "values": { "priority": "2" } }, "connect": { "odoo": "odoo" } }
```

```json
{ "name": "searchRecords", "node": "odoo/search-records@1", "inputs": { "model": "res.partner", "domain": [ [ "is_company", "=", true ] ], "fields": [ "name" ] }, "connect": { "odoo": "odoo" } }
```

## Use it

`examples/odoo-create-records.json` is ejected as `workflows/v1/odoo-create-records/odoo-create-records.json`: `POST /odoo/create-records` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://www.odoo.com/documentation/19.0/developer/reference/external_api.html) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.3: a wrong field or argument is `invalid_input`, not `upstream_unavailable` (CAT-57).
- 0.1.0: first release.
