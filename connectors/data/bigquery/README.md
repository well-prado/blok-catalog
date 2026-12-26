# bigquery

Run parameterized SQL on Google BigQuery and stream rows into a table through the BigQuery API v2.

| Node | What it does | Effects |
|---|---|---|
| `bigquery/query@1` | Runs one GoogleSQL statement with named parameters (@name) and answers its rows, up to 10,000. `{sql, params?, maxRows?, location?, maxBytesBilled?}` → `{rows, totalRows, affectedRows, bytesProcessed}` | `bigquery.query` |
| `bigquery/insert-rows@1` | Streams up to 500 rows into a table. Rows BigQuery refuses come back one by one; the good ones go in. `{dataset, table, rows}` → `{inserted, refused}` | `bigquery.write` |

Errors are the catalog's common codes (STANDARD.md), the message in BigQuery's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. A 403 whose reason is a rate limit is `rate_limited`, a spent daily quota `quota_exceeded`.

## Connection

`google`, provider `google`:

- `accessToken`: A Google OAuth 2.0 access token with the bigquery scope (secret). BLOK renews it for a connected account.
- `projectId`: The Google Cloud project that runs (and pays for) the queries.
- `apiBase`: Optional. Default https://bigquery.googleapis.com; the tests point it at the fake.

```bash
blokctl connection add google --name google --field accessToken=<accessToken> --field projectId=<projectId>
```

## Writing twice

`query` sends a `requestId` made from `ctx.stepKey`: for 15 minutes BigQuery answers a repeated one with the first job's
result. `insert-rows` sends an `insertId` per row, which BigQuery uses to drop a repeat sent within about a minute (best effort).

## Steps

```json
{ "name": "query", "node": "bigquery/query@1", "inputs": { "sql": "select name, n from t where name = @name", "params": { "name": "Ada", "ids": [ 1, 2 ] } }, "connect": { "google": "google" } }
```

```json
{ "name": "insertRows", "node": "bigquery/insert-rows@1", "inputs": { "dataset": "d", "table": "t", "rows": [ { "name": "Ada" }, { "nope": 1 } ] }, "connect": { "google": "google" } }
```

## Use it

`examples/bigquery-query.json` is ejected as `workflows/v1/bigquery-query/bigquery-query.json`: `POST /bigquery/query` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://cloud.google.com/bigquery/docs/reference/rest) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add google --name google-app --field clientId=... --field clientSecret=...
blokctl connection connect google --connector bigquery
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Turn on this API in the Google Cloud project of the client. While the project's consent
screen is in Testing, Google ends the sign-in after seven days: publish it, or keep it Internal to your Workspace.
`projectId` stays in an ordinary connection with the account's name.

## Changelog

- 0.1.3: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.1.0: first release.
