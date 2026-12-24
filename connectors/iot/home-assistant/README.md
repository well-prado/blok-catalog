# home-assistant

Read a home's sensors and devices and control them through Home Assistant's REST API.

| Node | What it does | Effects |
|---|---|---|
| `home-assistant/call-action@1` | Runs an action (the old name is service), such as light.turn_on, and waits until it is done. `{action, entityId?, data?}` → `{status, changed?}` | `home-assistant.action` |
| `home-assistant/get-state@1` | Reads one entity's state. `{entityId}` → `{entityId, state, attributes, changedAt}` | none |
| `home-assistant/list-states@1` | Lists the states of every entity, or of one domain. `{domain?}` → `{states}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Home Assistant's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`home-assistant`, provider `home-assistant`:

- `url`: The server's address, e.g. http://homeassistant.local:8123.
- `token`: A long-lived access token (secret), made on the user's profile page.

```bash
blokctl connection add home-assistant --name home-assistant --field url=<url> --field token=<token>
```

## Writing twice

Home Assistant takes no idempotency key. So `call-action` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_done"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "callAction", "node": "home-assistant/call-action@1", "inputs": { "action": "light.turn_on", "entityId": "light.kitchen", "data": { "brightness": 180 } }, "connect": { "home-assistant": "home-assistant" } }
```

```json
{ "name": "getState", "node": "home-assistant/get-state@1", "inputs": { "entityId": "light.kitchen" }, "connect": { "home-assistant": "home-assistant" } }
```

```json
{ "name": "listStates", "node": "home-assistant/list-states@1", "inputs": { "domain": "light" }, "connect": { "home-assistant": "home-assistant" } }
```

## Use it

`examples/home-assistant-call-action.json` is ejected as `workflows/v1/home-assistant-call-action/home-assistant-call-action.json`: `POST /home-assistant/call-action` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.home-assistant.io/docs/api/rest/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
