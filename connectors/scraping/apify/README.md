# apify

Run Apify Actors (scrapers for Google Maps, Instagram, Amazon and thousands of sites), follow them and read their results.

| Node | What it does | Effects |
|---|---|---|
| `apify/run-actor@1` | Starts an Actor and waits for it up to 60 seconds; a longer run goes on, and get-run or a webhook tells when it ends. `{actor, input?, waitSeconds?, maxItems?, maxCostUsd?, timeoutSeconds?, memoryMb?, build?, webhookUrl?}` → `{status, runId?, state?, message?, datasetId?, storeId?, costUsd?}` | `apify.run` |
| `apify/get-run@1` | Reads a run: whether it ended and how, and where its results are. `{runId, waitSeconds?}` → `{runId, state, message, datasetId, storeId, costUsd}` | none |
| `apify/list-items@1` | Reads a dataset's rows: a run's results, a page at a time. `{datasetId, limit?, offset?, fields?}` → `{items, total, nextOffset}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Apify's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`apify`, provider `apify`:

- `token`: An API token (secret), from Settings, API & Integrations.
- `apiBase`: Optional. Default https://api.apify.com/v2; the tests point it at the fake.

```bash
blokctl connection add apify --name apify --field token=<token>
```

An Actor is named `owner/name`, as in its page's address: `apify/website-content-crawler`. Its `input` is what the Actor's Input tab
shows as JSON. A run spends your Apify credit; `maxCostUsd` caps it.

## Writing twice

Apify takes no idempotency key. So `run-actor` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_started"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "runActor", "node": "apify/run-actor@1", "inputs": { "actor": "apify/website-content-crawler", "input": { "startUrls": [ { "url": "https://example.com" } ] }, "waitSeconds": 30 }, "connect": { "apify": "apify" } }
```

```json
{ "name": "getRun", "node": "apify/get-run@1", "inputs": { "runId": "r1", "waitSeconds": 10 }, "connect": { "apify": "apify" } }
```

```json
{ "name": "listItems", "node": "apify/list-items@1", "inputs": { "datasetId": "d1", "limit": 1, "fields": [ "title" ] }, "connect": { "apify": "apify" } }
```

## Use it

`examples/apify-run-actor.json` is ejected as `workflows/v1/apify-run-actor/apify-run-actor.json`: `POST /apify/run-actor` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.apify.com/api/v2) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
