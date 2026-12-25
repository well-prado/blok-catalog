# grafana-oncall

Open and resolve alerts in Grafana OnCall (Grafana Cloud IRM) through a formatted webhook integration.

| Node | What it does | Effects |
|---|---|---|
| `grafana-oncall/send-alert@1` | Opens an alert, adds to the open one with the same alertUid, or resolves it (state ok). The alertUid is the step's own key unless given, so a repeated step never opens a second alert. `{title, message?, state?, alertUid?, imageUrl?, link?}` → `{alertUid}` | `alert.create` |

Grafana Cloud has OnCall inside IRM; the integration is the same "Formatted webhook" there.

Errors are the catalog's common codes (STANDARD.md), the message in Grafana OnCall's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`grafana-oncall`, provider `grafana-oncall`:

- `webhookUrl`: The address of a "Formatted webhook" integration (secret: it holds the integration's token).

```bash
blokctl connection add grafana-oncall --name grafana-oncall --field webhookUrl=<webhookUrl>
```

## Writing twice

An alert is one per `alertUid`, which is `ctx.stepKey` unless the step gives one: a repeated step adds to the same open alert
instead of opening a second, so `upstream_unavailable` is retried.

## Steps

```json
{"name": "sendAlert", "node": "grafana-oncall/send-alert@1", "inputs": {"title": "Disk is full", "message": "db1 has 2% left", "link": "https://example.com/db1"}, "connect": {"grafana-oncall": "grafana-oncall"}}
```

## Use it

`examples/grafana-oncall-send-alert.json` is ejected as `workflows/v1/grafana-oncall-send-alert/grafana-oncall-send-alert.json`: `POST /grafana-oncall/send-alert` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://grafana.com/docs/oncall/latest/configure/integrations/references/webhook/) shows them; a test scripts each
refusal, a 5xx and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release (Plane CAT-95).
