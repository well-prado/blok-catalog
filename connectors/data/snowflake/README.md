# snowflake

Queries and changes a Snowflake account over its [SQL API](https://docs.snowflake.com/en/developer-guide/sql-api/index), with no driver to install.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `snowflake/execute@1` | Runs one writing statement (INSERT, UPDATE, DELETE, MERGE, COPY INTO, CALL, DDL) on the Snowflake SQL API | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `quota_exceeded`, `rate_limited`, `timeout`, `upstream_unavailable` | `snowflake.write` |
| `snowflake/query@1` | Runs one reading statement (SELECT, WITH, SHOW, DESCRIBE, EXPLAIN, LIST) on the Snowflake SQL API and answers its rows, waiting while it runs | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `quota_exceeded`, `rate_limited`, `timeout`, `upstream_unavailable` | none |

## Steps

```json
{"name": "sales", "node": "snowflake/query@1", "inputs": {"sql": "SELECT day, SUM(total) AS total FROM sales WHERE region = ? GROUP BY day", "params": ["${request.body.region}"]}, "connect": {"snowflake": "snowflake"}}
```

```json
{"name": "save", "node": "snowflake/execute@1", "inputs": {"sql": "INSERT INTO events (id, doc) SELECT ?, PARSE_JSON(?)", "params": ["${request.body.id}", "${request.body.doc}"]}, "connect": {"snowflake": "snowflake"}}
```

## Signing in

Give `token` (a programmatic access token or an OAuth token), or `user` and `privateKey` for a key pair. The key's public
half goes on the user with `ALTER USER <user> SET RSA_PUBLIC_KEY = '...'`. The nodes never keep a password.

## A write is not repeated

The step's key makes Snowflake's `requestId`. A repeated step sends the same one with `retry=true`, and Snowflake does not
run again a statement that already succeeded. So `timeout` and `upstream_unavailable` are retryable on `execute`.

## Good to know

- `query` takes only statements that read, and refuses `->>`, which chains a second statement.
- One statement for each call. A statement still running is asked about until `timeoutMs`; Snowflake then stops it.
- Decimals and integers beyond 2^53 come as text. Times keep milliseconds; one without a zone is read as UTC.
- `warehouse`, `database`, `schema` and `role` are case-sensitive, usually in capitals.

## Connection

`snowflake`, provider `snowflake`:

- `account`: The account identifier, <organization>-<account>, as in <organization>-<account>.snowflakecomputing.com.
- `token`: A programmatic access token or OAuth token (secret). Leave it out to sign in with a key pair.
- `tokenType`: Optional. PROGRAMMATIC_ACCESS_TOKEN or OAUTH; Snowflake reads it from the token otherwise.
- `user`: The user of the key pair.
- `privateKey`: The user's private key in PEM (secret).
- `privateKeyPassphrase`: Optional. The key's passphrase (secret).
- `warehouse`: Optional. Default: the user's own. Case matters.
- `database`: Optional. Case matters.
- `schema`: Optional. Case matters.
- `role`: Optional. Case matters.
- `apiBase`: Optional. Base URL; default https://<account>.snowflakecomputing.com.

```bash
blokctl connection add snowflake --name snowflake --field account=<organization>-<account> --field token=<token> --field warehouse=<WAREHOUSE> --field database=<DATABASE>
```

## Fake and tests

Snowflake has no server to run locally: `fake/server.ts` answers as its public documentation says. The connector has not run
against a real account yet.

```bash
bun test             # from this folder
bun run fake         # the fake alone: prints the connection to bind
```

## Changelog

- 0.1.0: first release.
