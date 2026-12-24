# onfleet

Create Onfleet delivery tasks and follow them.

| Node | What it does | Effects |
|---|---|---|
| `onfleet/create-task@1` | Creates a delivery or a pickup for the drivers. `{address, recipientName?, recipientPhone?, notes?, pickup?, completeAfter?, completeBefore?, quantity?}` → `{status, id?, shortId?, state?, trackingUrl?, workerId?, succeeded?}` | `onfleet.write` |
| `onfleet/get-task@1` | Reads a task: who has it and whether it was delivered. `{id}` → `{id, shortId, state, trackingUrl, workerId, succeeded}` | none |
| `onfleet/delete-task@1` | Deletes a task no driver has started. `{id}` → `{deleted}` | `onfleet.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Onfleet's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`onfleet`, provider `onfleet`:

- `apiKey`: The API key (secret).
- `apiBase`: Optional. Default https://onfleet.com/api/v2; the tests point it at the fake.

```bash
blokctl connection add onfleet --name onfleet --field apiKey=<apiKey>
```

## Writing twice

Onfleet takes no idempotency key. So `create-task` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createTask", "node": "onfleet/create-task@1", "inputs": { "address": "543 Howard St, San Francisco, CA", "recipientName": "Ada", "recipientPhone": "+14155550100" }, "connect": { "onfleet": "onfleet" } }
```

```json
{ "name": "getTask", "node": "onfleet/get-task@1", "inputs": { "id": "t2" }, "connect": { "onfleet": "onfleet" } }
```

```json
{ "name": "deleteTask", "node": "onfleet/delete-task@1", "inputs": { "id": "t1" }, "connect": { "onfleet": "onfleet" } }
```

## Use it

`examples/onfleet-create-task.json` is ejected as `workflows/v1/onfleet-create-task/onfleet-create-task.json`: `POST /onfleet/create-task` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.onfleet.com/reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
