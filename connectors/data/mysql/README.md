# mysql

Queries and changes a MySQL 8 or MariaDB database with `mysql2` (3.27.0).

An app whose own project database is Postgres or SQLite does not need this for its own tables: `db/query@1` and
`db/write@1` are for those. This is for a MySQL that already exists.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `mysql/execute@1` | Runs one writing statement in a transaction of its own on a MySQL or MariaDB database | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `provider_rejected`, `timeout`, `upstream_unavailable`, `mysql_not_applied` | `mysql.write` |
| `mysql/query@1` | Runs one reading statement (SELECT, WITH, SHOW, DESCRIBE, EXPLAIN, TABLE, VALUES) in a READ ONLY transaction on a MySQL or MariaDB database and answers its rows | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `provider_rejected`, `timeout`, `upstream_unavailable` | none |

## Steps

```json
{"name": "late", "node": "mysql/query@1", "inputs": {"sql": "SELECT id, total FROM invoices WHERE customer_id = ? AND due_at < NOW()", "params": ["${request.body.customerId}"]}, "connect": {"mysql": "mysql"}}
```

```json
{"name": "pay", "node": "mysql/execute@1", "inputs": {"sql": "UPDATE invoices SET paid_at = NOW() WHERE id = ? AND paid_at IS NULL", "params": ["${request.body.id}"], "expectRows": 1, "once": true}, "connect": {"mysql": "mysql"}}
```

## Exactly once

MySQL takes no idempotency key. By default a step that has started before changes nothing and answers `maybe_applied`.
With `"once": true` the write happens exactly once: the step's key is kept in the same transaction as the write, and a
repeated step answers what the first one did. It needs this table in the MySQL database:

```sql
CREATE TABLE blok_once (
  step_key CHAR(64) PRIMARY KEY,
  result TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

Rows older than your longest durable run can be deleted. MySQL commits DDL at once, so `once` refuses it.

## Errors

- `mysql_not_applied` (retryable): the connection never opened, dropped before the commit, or lost a lock (deadlock, lock
  wait). Nothing changed, so the retry writes (`nothingDone`).
- `upstream_unavailable` on `execute`: the answer to `COMMIT` was lost, or a procedure or DDL was under way. It may have
  been applied.
- `conflict`: a unique or foreign key, or `expectRows` not met. `provider_rejected`: a `SIGNAL` from a trigger or procedure.
- `timeout`: the statement was stopped and its transaction rolled back.

## Good to know

- `query` refuses anything whose first word does not read, because MySQL runs `DROP TABLE` even inside a read-only
  transaction. What passes runs in a `READ ONLY` transaction. A user with only `SELECT` is still the best guard.
- `DATETIME` comes back as MySQL's own text, with no time zone added. `DECIMAL` comes as text, so no cent is lost.
- For `IN` with a list, send the list as one parameter: `WHERE id MEMBER OF (CAST(? AS JSON))`.
- `tls` is `verify` (default), `no-verify` (encrypted, any certificate) or `off`. A managed database whose certificate comes from a private authority needs `ca`, its PEM. With `off`, MySQL 8 sends its login key in the clear: only for a private network.

## Connection

`mysql`, provider `mysql`:

- `host`: The server's host name.
- `port`: Optional. Default 3306.
- `user`: The user.
- `password`: The user's password (secret).
- `database`: The database the nodes work in.
- `tls`: Optional. verify (default), no-verify (TLS, any certificate) or off.
- `ca`: Optional. The PEM certificate authority of a server whose certificate is private (RDS, DigitalOcean, Aiven).

```bash
blokctl connection add mysql --name mysql --field host=<host> --field user=<user> --field password=<password> --field database=<name>
```

The app installs the driver: `bun add mysql2@3.27.0`.

## Fake and tests

`fake/server.ts` starts mysql:8.4 in Docker (`kit/docker.ts`) on a free port of 127.0.0.1, and removes that one container at
the end. The tests need Docker.

```bash
bun test             # from this folder
bun run fake         # the server alone: prints the connection to bind; Ctrl-C removes it
```

## Changelog

- 0.1.0: first release.
