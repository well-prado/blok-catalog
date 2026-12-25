# loki

Logs in Grafana Loki, your own or Grafana Cloud: push lines, search them and count them with LogQL.

| Node | What it does | Effects |
|---|---|---|
| `loki/push-logs@1` | Writes up to 1,000 log lines. Repeating it adds nothing. `{labels, lines}` → `{written}` | `loki.write` |
| `loki/query-logs@1` | Searches log lines with LogQL. `{query, from?, to?, limit?, order?}` → `{lines}` | none |
| `loki/query-metric@1` | Counts or measures logs with a LogQL metric query, at one moment. `{query, at?}` → `{values}` | none |
| `loki/list-label-values@1` | Lists the values a label has, e.g. every app that logs. `{label, from?, to?, query?}` → `{values}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Grafana Loki's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`loki`, provider `loki`:

- `url`: The server's address, e.g. http://loki:3100 or https://logs-prod-012.grafana.net.
- `username`: For basic authentication: Grafana Cloud's user number.
- `password`: Its password or access policy token (secret).
- `tenant`: The X-Scope-OrgID, for a server with several tenants.

```bash
blokctl connection add loki --name loki --field url=<url>
```

Labels name a stream: keep them few (app, env, level) and put what changes with each line (a request's id) in `metadata`. Loki refuses a line older
than a week or so (`reject_old_samples_max_age`). The same line, labels and time written twice are kept once, so a repeated step adds nothing.

## Steps

```json
{ "name": "pushLogs", "node": "loki/push-logs@1", "inputs": { "labels": { "app": "loja" }, "lines": [ { "time": "2026-01-01T00:00:00.1234567Z", "line": "oi", "metadata": { "trace": "1" } }, { "time": "2026-01-01T00:00:00Z", "line": "erro", "labels": { "level": "error" } } ] }, "connect": { "loki": "loki" } }
```

```json
{ "name": "queryLogs", "node": "loki/query-logs@1", "inputs": { "query": "{app=\"loja\"}", "from": "2026-01-01T00:00:00Z", "limit": 10 }, "connect": { "loki": "loki" } }
```

```json
{ "name": "queryMetric", "node": "loki/query-metric@1", "inputs": { "query": "sum by (level) (count_over_time({app=\"loja\"}[1h]))" }, "connect": { "loki": "loki" } }
```

```json
{ "name": "listLabelValues", "node": "loki/list-label-values@1", "inputs": { "label": "app" }, "connect": { "loki": "loki" } }
```

## Use it

`examples/loki-push-logs.json` is ejected as `workflows/v1/loki-push-logs/loki-push-logs.json`: `POST /loki/push-logs` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://grafana.com/docs/loki/latest/reference/loki-http-api/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
