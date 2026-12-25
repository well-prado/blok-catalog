# opsgenie

Open, acknowledge and close Opsgenie alerts through its Alert API.

| Node | What it does | Effects |
|---|---|---|
| `opsgenie/create-alert@1` | Opens an alert, or adds to the open one with the same alias. The alias is the step's own key unless given, so a repeated step never opens a second alert. `{message, alias?, description?, priority?, responders?, visibleTo?, tags?, actions?, details?, entity?, source?, user?, note?}` → `{alias, requestId}` | `alert.create` |
| `opsgenie/acknowledge-alert@1` | Marks an open alert as seen, which stops its escalation. Opsgenie takes the request and does it a moment later. `{alias?, id?, user?, source?, note?}` → `{requestId}` | `alert.acknowledge` |
| `opsgenie/close-alert@1` | Closes an alert. Opsgenie takes the request and does it a moment later. `{alias?, id?, user?, source?, note?}` → `{requestId}` | `alert.close` |

Atlassian is moving Opsgenie's customers to Jira Service Management and Compass: check the state of your account before
building something new on it.

Errors are the catalog's common codes (STANDARD.md), the message in Opsgenie's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`opsgenie`, provider `opsgenie`:

- `apiKey`: An API integration's key (secret).
- `apiBase`: Optional. Default https://api.opsgenie.com; https://api.eu.opsgenie.com for an account in the EU, the fake in tests.

```bash
blokctl connection add opsgenie --name opsgenie --field apiKey=<apiKey>
```

## Writing twice

An alert is one per `alias`, which is `ctx.stepKey` unless the step gives one: a repeated step adds to the same open alert
instead of opening a second, so `upstream_unavailable` is retried.

## Steps

```json
{"name": "createAlert", "node": "opsgenie/create-alert@1", "inputs": {"message": "Disk is full", "priority": "P1", "tags": ["db"]}, "connect": {"opsgenie": "opsgenie"}}
```

```json
{"name": "acknowledgeAlert", "node": "opsgenie/acknowledge-alert@1", "inputs": {"alias": "disk-db1", "note": "Looking"}, "connect": {"opsgenie": "opsgenie"}}
```

```json
{"name": "closeAlert", "node": "opsgenie/close-alert@1", "inputs": {"alias": "disk-db1", "note": "Fixed"}, "connect": {"opsgenie": "opsgenie"}}
```

## Use it

`examples/opsgenie-create-alert.json` is ejected as `workflows/v1/opsgenie-create-alert/opsgenie-create-alert.json`: `POST /opsgenie/create-alert` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.opsgenie.com/docs/alert-api) shows them; a test scripts each
refusal, a 5xx and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release (Plane CAT-95).
