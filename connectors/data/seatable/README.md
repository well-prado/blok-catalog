# seatable

Read, add and update the rows of a SeaTable base, and query them with SQL.

| Node | What it does | Effects |
|---|---|---|
| `seatable/list-rows@1` | Lists a table's rows, by column name. `{table, view?, start?, limit?}` → `{rows}` | none |
| `seatable/add-rows@1` | Adds rows to a table. `{table, rows, defaults?}` → `{status, ids?}` | `seatable.write` |
| `seatable/update-rows@1` | Changes some columns of rows. `{table, updates}` → `{updated}` | `seatable.write` |
| `seatable/query@1` | Runs a SELECT over the base's tables. `{sql, params?}` → `{rows}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in SeaTable's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`seatable`, provider `seatable`:

- `url`: The server: https://cloud.seatable.io or your own.
- `apiToken`: The base's API token (secret): one token opens one base.

```bash
blokctl connection add seatable --name seatable --field url=<url> --field apiToken=<apiToken>
```

## Writing twice

SeaTable takes no idempotency key. So `add-rows` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "listRows", "node": "seatable/list-rows@1", "inputs": { "table": "Contacts" }, "connect": { "seatable": "seatable" } }
```

```json
{ "name": "addRows", "node": "seatable/add-rows@1", "inputs": { "table": "Contacts", "rows": [ { "Name": "Ada" } ] }, "connect": { "seatable": "seatable" } }
```

```json
{ "name": "updateRows", "node": "seatable/update-rows@1", "inputs": { "table": "Contacts", "updates": [ { "id": "r1", "values": { "Name": "Ada L." } } ] }, "connect": { "seatable": "seatable" } }
```

```json
{ "name": "query", "node": "seatable/query@1", "inputs": { "sql": "select Name from Contacts where Age > ?", "params": [ 30 ] }, "connect": { "seatable": "seatable" } }
```

## Use it

`examples/seatable-list-rows.json` is ejected as `workflows/v1/seatable-list-rows/seatable-list-rows.json`: `POST /seatable/list-rows` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://api.seatable.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
