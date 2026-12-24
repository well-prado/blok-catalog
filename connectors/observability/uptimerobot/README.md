# uptimerobot

List, create, pause and resume UptimeRobot monitors.

| Node | What it does | Effects |
|---|---|---|
| `uptimerobot/list-monitors@1` | Lists the monitors with their status, a page at a time. `{status?, name?, url?, tags?, limit?, cursor?}` → `{monitors, cursor}` | none |
| `uptimerobot/create-monitor@1` | Starts watching an address over HTTP. `{name, url, interval?, timeout?, tags?}` → `{status, monitor?}` | `uptimerobot.write` |
| `uptimerobot/pause-monitor@1` | Stops a monitor's checks and alerts, e.g. during a deploy. `{id}` → `{monitor}` | `uptimerobot.write` |
| `uptimerobot/start-monitor@1` | Starts a paused monitor again. `{id}` → `{monitor}` | `uptimerobot.write` |

Errors are the catalog's common codes (STANDARD.md), the message in UptimeRobot's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`uptimerobot`, provider `uptimerobot`:

- `apiKey`: The account's main API key (secret).
- `apiBase`: Optional. Default https://api.uptimerobot.com/v3; the tests point it at the fake.

```bash
blokctl connection add uptimerobot --name uptimerobot --field apiKey=<apiKey>
```

## Writing twice

UptimeRobot takes no idempotency key. So `create-monitor` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "listMonitors", "node": "uptimerobot/list-monitors@1", "inputs": { "status": "UP" }, "connect": { "uptimerobot": "uptimerobot" } }
```

```json
{ "name": "createMonitor", "node": "uptimerobot/create-monitor@1", "inputs": { "name": "Site", "url": "https://example.com" }, "connect": { "uptimerobot": "uptimerobot" } }
```

```json
{ "name": "pauseMonitor", "node": "uptimerobot/pause-monitor@1", "inputs": { "id": "1" }, "connect": { "uptimerobot": "uptimerobot" } }
```

```json
{ "name": "startMonitor", "node": "uptimerobot/start-monitor@1", "inputs": { "id": "1" }, "connect": { "uptimerobot": "uptimerobot" } }
```

## Use it

`examples/uptimerobot-list-monitors.json` is ejected as `workflows/v1/uptimerobot-list-monitors/uptimerobot-list-monitors.json`: `POST /uptimerobot/list-monitors` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://uptimerobot.com/api/v3/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
