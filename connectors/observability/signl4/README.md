# signl4

Alert the people on duty with SIGNL4, and close the alert when the problem is over.

| Node | What it does | Effects |
|---|---|---|
| `signl4/send-alert@1` | Alerts the people on duty. `{title, message?, externalId?, service?, scenario?, location?, details?}` → `{status, eventId?}` | `signl4.alert` |
| `signl4/resolve-alert@1` | Closes the alert sent with an external id; repeating it changes nothing. `{externalId, acknowledge?}` → `{eventId}` | `signl4.alert` |

Errors are the catalog's common codes (STANDARD.md), the message in SIGNL4's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`signl4`, provider `signl4`:

- `teamSecret`: The team's secret (secret): the last part of its webhook address.
- `apiBase`: Optional. Default https://connect.signl4.com/webhook; the tests point it at the fake.

```bash
blokctl connection add signl4 --name signl4 --field teamSecret=<teamSecret>
```

## Writing twice

SIGNL4 takes no idempotency key. So `send-alert` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "sendAlert", "node": "signl4/send-alert@1", "inputs": { "title": "Database down", "message": "No answer for 5 minutes", "externalId": "db-1", "scenario": "single_ack" }, "connect": { "signl4": "signl4" } }
```

```json
{ "name": "resolveAlert", "node": "signl4/resolve-alert@1", "inputs": { "externalId": "db-1" }, "connect": { "signl4": "signl4" } }
```

## Use it

`examples/signl4-send-alert.json` is ejected as `workflows/v1/signl4-send-alert/signl4-send-alert.json`: `POST /signl4/send-alert` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://connect.signl4.com/webhook/docs/index.html) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
