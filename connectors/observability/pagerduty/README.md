# pagerduty

Open, acknowledge and resolve PagerDuty alerts through the Events API v2.

| Node | What it does | Effects |
|---|---|---|
| `pagerduty/trigger-alert@1` | Opens an alert, or adds to the open one with the same dedupKey. `{summary, source, severity, dedupKey?, component?, group?, class?, details?, links?, timestamp?}` → `{dedupKey, message}` | `pagerduty.alert` |
| `pagerduty/acknowledge-alert@1` | Marks an alert as being looked at: PagerDuty stops escalating it. Repeating it changes nothing. `{dedupKey}` → `{dedupKey, message}` | `pagerduty.alert` |
| `pagerduty/resolve-alert@1` | Closes an alert. Repeating it changes nothing. `{dedupKey}` → `{dedupKey, message}` | `pagerduty.alert` |
| `pagerduty/verify-webhook@1` | Checks the X-PagerDuty-Signature of a V3 webhook and answers what happened to an incident. `{signature, body}` → `{type, at, data}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in PagerDuty's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`pagerduty`, provider `pagerduty`:

- `routingKey`: The service's integration key for Events API v2 (secret).
- `apiBase`: Optional. Default https://events.pagerduty.com; the tests point it at the fake.

```bash
blokctl connection add pagerduty --name pagerduty --field routingKey=<routingKey>
```

An alert is known by its `dedupKey`. `trigger-alert` takes the step's key when none is given, so a retry of the step is the same
alert. Give your own key (`disk-full-db1`) when a later run must resolve it, or when the same problem may trigger again.

## Steps

```json
{ "name": "triggerAlert", "node": "pagerduty/trigger-alert@1", "inputs": { "summary": "Disk full", "source": "db1", "severity": "critical", "details": { "free": 0 } }, "connect": { "pagerduty": "pagerduty" } }
```

```json
{ "name": "acknowledgeAlert", "node": "pagerduty/acknowledge-alert@1", "inputs": { "dedupKey": "disk-full-db1" }, "connect": { "pagerduty": "pagerduty" } }
```

```json
{ "name": "resolveAlert", "node": "pagerduty/resolve-alert@1", "inputs": { "dedupKey": "disk-full-db1" }, "connect": { "pagerduty": "pagerduty" } }
```

## Use it

`examples/pagerduty-trigger-alert.json` is ejected as `workflows/v1/pagerduty-trigger-alert/pagerduty-trigger-alert.json`: `POST /pagerduty/trigger-alert` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.pagerduty.com/docs/send-alert-event) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## More steps

Connection fields added in this version:

- `webhookSecret`: Optional. The webhook subscription's secret (secret), for verify-webhook.

```json
{ "name": "verifyWebhook", "node": "pagerduty/verify-webhook@1", "inputs": { "signature": "${request.headers.x-pagerduty-signature}", "body": "${request.rawBody}" }, "connect": { "pagerduty": "pagerduty" } }
```

## Changelog

- 0.2.0: `pagerduty/verify-webhook@1`.
- 0.1.0: first release.
