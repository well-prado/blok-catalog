# phantombuster

Launch PhantomBuster agents and read what they found, through the PhantomBuster API v2.

| Node | What it does | Effects |
|---|---|---|
| `phantombuster/launch-agent@1` | Puts an agent in the launch queue. Every launch spends the plan's execution time. `{agentId, argument?, bonusArgument?, maxRunning?}` → `{status, containerId?}` | `phantombuster.launch` |
| `phantombuster/get-run@1` | Reads how a run is going. `{containerId}` → `{state, done, exitCode, endReason}` | none |
| `phantombuster/get-result@1` | Reads a finished run's result object. `{containerId}` → `{result}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in PhantomBuster's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`phantombuster`, provider `phantombuster`:

- `apiKey`: The workspace's API key (secret).
- `apiBase`: Optional. Default https://api.phantombuster.com/api/v2; the tests point it at the fake.

```bash
blokctl connection add phantombuster --name phantombuster --field apiKey=<apiKey>
```

## Writing twice

PhantomBuster takes no idempotency key. So `launch-agent` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_launched"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "launchAgent", "node": "phantombuster/launch-agent@1", "inputs": { "agentId": "11", "bonusArgument": { "numberOfProfiles": 5 } }, "connect": { "phantombuster": "phantombuster" } }
```

```json
{ "name": "getRun", "node": "phantombuster/get-run@1", "inputs": { "containerId": "c1" }, "connect": { "phantombuster": "phantombuster" } }
```

```json
{ "name": "getResult", "node": "phantombuster/get-result@1", "inputs": { "containerId": "c1" }, "connect": { "phantombuster": "phantombuster" } }
```

## Use it

`examples/phantombuster-launch-agent.json` is ejected as `workflows/v1/phantombuster-launch-agent/phantombuster-launch-agent.json`: `POST /phantombuster/launch-agent` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://hub.phantombuster.com/reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
