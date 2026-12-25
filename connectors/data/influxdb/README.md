# influxdb

Time series in InfluxDB 2, 3 or Cloud: write points and query them with InfluxQL, SQL (3) or Flux (2).

| Node | What it does | Effects |
|---|---|---|
| `influxdb/write-points@1` | Writes up to 5,000 points. Repeating it leaves the same points. `{bucket, points, integers?}` → `{written}` | `influxdb.write` |
| `influxdb/query@1` | Runs an InfluxQL SELECT, on InfluxDB 2, 3 and Cloud. `{bucket, q, params?}` → `{rows}` | none |
| `influxdb/query-sql@1` | Runs a SQL SELECT, on InfluxDB 3. `{database, sql, params?}` → `{rows}` | none |
| `influxdb/query-flux@1` | Runs a Flux query, on InfluxDB 2 and Cloud. `{flux}` → `{rows}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in InfluxDB's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`influxdb`, provider `influxdb`:

- `url`: The server's address, e.g. http://influxdb:8086 (3: port 8181).
- `token`: An API token (secret).
- `org`: The organization's name: InfluxDB 2 and Cloud need it, 3 does not.

```bash
blokctl connection add influxdb --name influxdb --field url=<url> --field token=<token>
```

A point is named by its measurement, tags and time: writing it again replaces its fields, so a repeated step leaves one point. That is why every point
gives its time. InfluxDB 3 writes and answers InfluxQL at the same addresses as 2.

## Steps

```json
{ "name": "writePoints", "node": "influxdb/write-points@1", "inputs": { "bucket": "metrics", "points": [ { "measurement": "cpu load", "tags": { "host": "a,b" }, "fields": { "value": 1, "n": 2, "note": "say \"hi\"", "up": true }, "time": "2026-01-01T00:00:00Z" } ], "integers": [ "n" ] }, "connect": { "influxdb": "influxdb" } }
```

```json
{ "name": "query", "node": "influxdb/query@1", "inputs": { "bucket": "metrics", "q": "SELECT mean(value) FROM cpu WHERE host = $h GROUP BY host", "params": { "h": "a" } }, "connect": { "influxdb": "influxdb" } }
```

```json
{ "name": "querySql", "node": "influxdb/query-sql@1", "inputs": { "database": "metrics", "sql": "SELECT * FROM cpu WHERE host = $h", "params": { "h": "a" } }, "connect": { "influxdb": "influxdb" } }
```

```json
{ "name": "queryFlux", "node": "influxdb/query-flux@1", "inputs": { "flux": "from(bucket: \"metrics\") |> range(start: 0)" }, "connect": { "influxdb": "influxdb" } }
```

## Use it

`examples/influxdb-write-points.json` is ejected as `workflows/v1/influxdb-write-points/influxdb-write-points.json`: `POST /influxdb/write-points` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.influxdata.com/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
