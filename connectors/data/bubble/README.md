# bubble

Read and write the things of a Bubble app through its Data API, and run its backend workflows.

| Node | What it does | Effects |
|---|---|---|
| `bubble/find-things@1` | Finds things of a type, a page at a time. `{type, constraints?, sortBy?, descending?, limit?, offset?}` → `{things, remaining}` | none |
| `bubble/create-thing@1` | Creates a thing. `{type, fields}` → `{status, id?}` | `bubble.write` |
| `bubble/update-thing@1` | Changes some fields of a thing. `{type, id, fields}` → `{updated}` | `bubble.write` |
| `bubble/run-workflow@1` | Runs a backend workflow of the app. `{workflow, parameters?}` → `{status, response?}` | `bubble.workflow` |

Errors are the catalog's common codes (STANDARD.md), the message in Bubble's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`bubble`, provider `bubble`:

- `url`: The app's API root: https://acme.bubbleapps.io/version-live/api/1.1, or your domain's.
- `apiToken`: An API token (secret): Settings, API.

```bash
blokctl connection add bubble --name bubble --field url=<url> --field apiToken=<apiToken>
```

Turn the Data API on for each type in Settings, API; privacy rules decide what the token sees and changes.

## Writing twice

Bubble takes no idempotency key. So `create-thing`, `run-workflow` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` or `{"status": "maybe_done"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "findThings", "node": "bubble/find-things@1", "inputs": { "type": "Rental Unit", "constraints": [ { "field": "name", "condition": "equals", "value": "A" } ] }, "connect": { "bubble": "bubble" } }
```

```json
{ "name": "createThing", "node": "bubble/create-thing@1", "inputs": { "type": "user note", "fields": { "text": "Hi" } }, "connect": { "bubble": "bubble" } }
```

```json
{ "name": "updateThing", "node": "bubble/update-thing@1", "inputs": { "type": "note", "id": "1x3", "fields": { "text": "Bye" } }, "connect": { "bubble": "bubble" } }
```

```json
{ "name": "runWorkflow", "node": "bubble/run-workflow@1", "inputs": { "workflow": "notify", "parameters": { "user": "1x2" } }, "connect": { "bubble": "bubble" } }
```

## Use it

`examples/bubble-find-things.json` is ejected as `workflows/v1/bubble-find-things/bubble-find-things.json`: `POST /bubble/find-things` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://manual.bubble.io/core-resources/api/the-bubble-api/the-data-api/data-api-requests) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
