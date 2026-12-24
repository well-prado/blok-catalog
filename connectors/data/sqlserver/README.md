# sqlserver

Queries and changes a Microsoft SQL Server or Azure SQL database with `mssql` (12.8.9). It signs in with a SQL login.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `sqlserver/execute@1` | Runs one writing statement in a transaction of its own on a SQL Server or Azure SQL database, and answers the rows of its OUTPUT clause | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `provider_rejected`, `timeout`, `upstream_unavailable`, `sqlserver_not_applied` | `sqlserver.write` |
| `sqlserver/query@1` | Runs one query on a SQL Server or Azure SQL database and answers the rows of its first result | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `provider_rejected`, `timeout`, `upstream_unavailable` | none |

## Steps

```json
{"name": "late", "node": "sqlserver/query@1", "inputs": {"sql": "SELECT id, total FROM invoices WHERE customer_id = @customer", "params": {"customer": "${request.body.customerId}"}}, "connect": {"sqlserver": "sqlserver"}}
```

```json
{"name": "create", "node": "sqlserver/execute@1", "inputs": {"sql": "INSERT INTO orders (customer_id) OUTPUT inserted.id VALUES (@customer)", "params": {"customer": "${request.body.customerId}"}, "once": true}, "connect": {"sqlserver": "sqlserver"}}
```

## Exactly once

SQL Server takes no idempotency key. By default a step that has started before changes nothing and answers
`maybe_applied`. With `"once": true` the write happens exactly once: the step's key is kept in the same transaction as the
write, and a repeated step answers what the first one did, its `OUTPUT` rows included. It needs this table:

```sql
CREATE TABLE blok_once (
  step_key CHAR(64) PRIMARY KEY,
  result NVARCHAR(MAX) NOT NULL,
  created_at DATETIME2 DEFAULT SYSUTCDATETIME()
);
```

## Errors

- `sqlserver_not_applied` (retryable): the connection never opened, dropped before the commit, or was a deadlock's victim.
  Nothing changed, so the retry writes (`nothingDone`).
- `upstream_unavailable` on `execute`: the answer to the commit was lost, or a procedure was under way. It may have been applied.
- `conflict`: a unique key, a foreign key or a check, or `expectRows` not met. `provider_rejected`: a `THROW` of your own.

## Good to know

- `query` runs in a transaction that is always rolled back, so nothing it writes stays. It refuses `COMMIT`. A procedure
  that commits by itself would still write: use a login that can only read.
- A batch in `execute` is all or nothing (`XACT_ABORT`); the node opens and commits the transaction.
- The driver reads `DECIMAL` and `MONEY` as floating point: past 15 digits, `CAST(total AS VARCHAR(40))` keeps every one.
- `BIGINT` comes as text. `DATETIME2` has no time zone and is read as UTC.
- For a list, send it as one parameter: `WHERE id IN (SELECT value FROM OPENJSON(@ids))`.
- `tls` is `verify` (default), `no-verify` (encrypted, any certificate) or `off`. A managed database whose certificate comes from a private authority needs `ca`, its PEM.

## Connection

`sqlserver`, provider `sqlserver`:

- `host`: The server's host name.
- `port`: Optional. Default 1433.
- `user`: The SQL login.
- `password`: The login's password (secret).
- `database`: The database the nodes work in.
- `tls`: Optional. verify (default), no-verify (TLS, any certificate) or off.
- `ca`: Optional. The PEM certificate authority of a server whose certificate is private (RDS, DigitalOcean, Aiven).

```bash
blokctl connection add sqlserver --name sqlserver --field host=<host> --field user=<login> --field password=<password> --field database=<name>
```

The app installs the driver: `bun add mssql@12.8.9`.

## Fake and tests

`fake/server.ts` starts SQL Server 2022 (x86, about 2 GB of memory) in Docker (`kit/docker.ts`) on a free port of 127.0.0.1, and removes that one container at
the end. The tests need Docker.

```bash
bun test             # from this folder
bun run fake         # the server alone: prints the connection to bind; Ctrl-C removes it
```

## Changelog

- 0.1.0: first release.
