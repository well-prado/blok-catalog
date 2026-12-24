# cratedb

Query and write CrateDB tables over its HTTP endpoint, with parameters.

| Node | What it does | Effects |
|---|---|---|
| `cratedb/query@1` | Runs a SELECT and answers its rows by column. `{sql, args?, schema?}` → `{rows}` | none |
| `cratedb/execute@1` | Runs one INSERT, UPDATE or DELETE, once or for many rows. `{sql, args?, bulkArgs?}` → `{status, rows?}` | `cratedb.write` |

Errors are the catalog's common codes (STANDARD.md), the message in CrateDB's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`cratedb`, provider `cratedb`:

- `url`: The cluster's address: https://acme.eks1.eu-west-1.aws.cratedb.net:4200.
- `user`: The database user.
- `password`: Their password (secret).

```bash
blokctl connection add cratedb --name cratedb --field url=<url> --field user=<user> --field password=<password>
```

## Writing twice

CrateDB takes no idempotency key. So `execute` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_done"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "query", "node": "cratedb/query@1", "inputs": { "sql": "select id, name from t where id > ?", "args": [ 1 ] }, "connect": { "cratedb": "cratedb" } }
```

```json
{ "name": "execute", "node": "cratedb/execute@1", "inputs": { "sql": "insert into t (id, name) values (?, ?)", "bulkArgs": [ [ 1, "Ada" ], [ 2, "Bob" ] ] }, "connect": { "cratedb": "cratedb" } }
```

## Use it

`examples/cratedb-query.json` is ejected as `workflows/v1/cratedb-query/cratedb-query.json`: `POST /cratedb/query` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://cratedb.com/docs/crate/reference/en/latest/interfaces/http.html) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
