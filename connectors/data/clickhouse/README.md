# clickhouse

Queries ClickHouse with parameters, inserts rows in batches and runs statements, over its HTTP interface. It works with
ClickHouse Cloud and with a server of your own.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `clickhouse/query@1` | Runs one reading statement in readonly mode. `{sql, params?, maxRows?, timeoutSeconds?}` → `{rows, truncated}` | the ones below | none |
| `clickhouse/insert@1` | Inserts up to 100,000 rows in one INSERT. `{table, rows, timeoutSeconds?}` → `{status, rows}` | the ones below | `clickhouse.write` |
| `clickhouse/execute@1` | Runs one statement that changes data or tables. `{sql, params?, repeatable?, timeoutSeconds?}` → `{status, writtenRows?}` | the ones below | `clickhouse.write` |

## Steps

```json
{"name": "top", "node": "clickhouse/query@1", "inputs": {"sql": "SELECT page, count() AS views FROM events WHERE at >= {since:DateTime} GROUP BY page ORDER BY views DESC LIMIT 10", "params": {"since": "2026-12-01 00:00:00"}}, "connect": {"clickhouse": "clickhouse"}}
```

```json
{"name": "save", "node": "clickhouse/insert@1", "inputs": {"table": "events", "rows": "${request.body.events}"}, "connect": {"clickhouse": "clickhouse"}}
```

```json
{"name": "forget", "node": "clickhouse/execute@1", "inputs": {"sql": "DELETE FROM events WHERE user_id = {user:String}", "params": {"user": "${request.body.userId}"}, "repeatable": true}, "connect": {"clickhouse": "clickhouse"}}
```

## Inserting once

The step's key goes with the insert as ClickHouse's deduplication token. A step that runs again (a crash, a lost answer)
then inserts once, its materialized views included, in a table that keeps those tokens:

- `ReplicatedMergeTree` tables and every table of ClickHouse Cloud do by default.
- A plain `MergeTree` does with `SETTINGS non_replicated_deduplication_window = 1000`:
  `ALTER TABLE events MODIFY SETTING non_replicated_deduplication_window = 1000`.

For any other table a step that has started before sends nothing and answers `{"status": "maybe_inserted"}`.

A table remembers a limited number of tokens, and a replicated one for a limited time (its
`replicated_deduplication_window` and `replicated_deduplication_window_seconds`). A step that runs again after its token was
forgotten inserts again, so raise them when a run may wait longer than that.

ClickHouse wants few, large inserts: send a batch per call (a queue or a `stream` trigger collects them), not a row.

`execute` has no such key: a step that has started before answers `maybe_done` and does nothing, unless you say
`"repeatable": true` for a statement that does no harm when it runs twice.

## Errors

- `invalid_input`: the SQL, a parameter or a row is wrong. An INSERT that touches over 100 partitions is one too.
- `not_found`: no such table or database. `conflict`: it exists already.
- `forbidden`: a missing grant, or a user whose profile sets `readonly = 1`, which refuses the settings the nodes send. Use
  `readonly = 2`, or a user with only `SELECT` granted.
- `timeout`: the statement passed `timeoutSeconds`. A write may have happened, so it is not retried.
- `provider_rejected`: the query needs more memory than its user may use. `quota_exceeded`: the user's quota.
- `rate_limited` (retryable): too many queries at once; this one did not start.
- `upstream_unavailable` (retryable): no answer, a replica or Keeper out, or too many parts waiting to merge.

## Good to know

- 64-bit integers and decimals come as text (`"18446744073709551615"`), so none is rounded. `toInt32(..)` or `toFloat64(..)`
  in the SQL gives a number.
- `query` runs with `readonly = 2`, which the statement cannot turn off. It can still read other addresses with table
  functions such as `url(..)`: never run SQL a caller wrote, and give the user only the grants it needs.
- `insert` takes dates as ISO 8601. A column the table does not have is refused; a `null` in a column that takes none becomes
  the column's default.
- `execute` waits for an `ALTER .. UPDATE` or `ALTER .. DELETE` to end on the server it reached.

## Connection

`clickhouse`, provider `clickhouse`:

- `url`: The HTTP interface's address: https://abc.eu-west-1.aws.clickhouse.cloud:8443, or http://host:8123.
- `user`: The user.
- `password`: Optional. The user's password (secret).
- `database`: Optional. The database the nodes work in; default is ClickHouse's own `default`.

```bash
blokctl connection add clickhouse --name clickhouse --field url=<url> --field user=<user> --field password=<password> --field database=<name>
```

## Use it

`examples/clickhouse-track-event.json` is ejected as `workflows/v1/clickhouse-track-event/clickhouse-track-event.json`:
`POST /clickhouse/events` stores a batch of page events for a signed-in caller. It needs this table:

```sql
CREATE TABLE events (page String, at DateTime('UTC'))
ENGINE = MergeTree ORDER BY (page, at)
SETTINGS non_replicated_deduplication_window = 1000;
```

## Fake and tests

`fake/server.ts` starts ClickHouse 26.12 in Docker (`kit/docker.ts`) on a free port of 127.0.0.1, and removes that one container
at the end. The tests need Docker; `CLICKHOUSE_IMAGE` picks another version (24.8 and 25.8 pass too).

```bash
bun test             # from this folder
bun run fake         # the server alone: prints the connection to bind; Ctrl-C removes it
```

## Changelog

- 0.1.0: first release.
