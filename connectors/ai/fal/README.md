# fal

Run any fal model (Flux, Kling, Veo, Seedance, speech and hundreds more): start it in the queue, follow it, and get its images, videos or audio.

| Node | What it does | Effects |
|---|---|---|
| `fal/start-run@1` | Puts a model's run in fal's queue; get-run answers its result, or a webhook brings it. `{model, input, webhookUrl?}` → `{status, runId?}` | `fal.run` |
| `fal/get-run@1` | Reads a run: its place in the queue, and what the model made once it ends. `{model, runId}` → `{state, position, output, error}` | none |
| `fal/cancel-run@1` | Takes a run out of the queue, or asks a running one to stop. `{model, runId}` → `{state}` | `fal.run` |
| `fal/verify-webhook@1` | Checks fal's signature over the raw body, with the keys fal publishes, and answers the run's result. `{requestId, userId, timestamp, signature, body}` → `{runId, state, output, error}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in fal's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`fal`, provider `fal`:

- `apiKey`: An API key (secret), from fal.ai/dashboard/keys.
- `apiBase`: Optional. Default https://queue.fal.run; the tests point it at the fake.

```bash
blokctl connection add fal --name fal --field apiKey=<apiKey>
```

A model is its id on fal's page, as `fal-ai/flux/schnell` or `fal-ai/kling-video/v3/pro/text-to-video`, and its `input` is what that page's API
tab shows. Every run spends credit.

## Writing twice

fal takes no idempotency key. So `start-run` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_started"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "startRun", "node": "fal/start-run@1", "inputs": { "model": "fal-ai/flux/schnell", "input": { "prompt": "a cat" }, "webhookUrl": "https://app.example.com/fal" }, "connect": { "fal": "fal" } }
```

```json
{ "name": "getRun", "node": "fal/get-run@1", "inputs": { "model": "fal-ai/flux/schnell", "runId": "r1" }, "connect": { "fal": "fal" } }
```

```json
{ "name": "cancelRun", "node": "fal/cancel-run@1", "inputs": { "model": "fal-ai/flux/schnell", "runId": "r1" }, "connect": { "fal": "fal" } }
```

```json
{ "name": "verifyWebhook", "node": "fal/verify-webhook@1", "inputs": { "requestId": "${request.headers.x-fal-webhook-request-id}", "userId": "${request.headers.x-fal-webhook-user-id}", "timestamp": "${request.headers.x-fal-webhook-timestamp}", "signature": "${request.headers.x-fal-webhook-signature}", "body": "${request.rawBody}" }, "connect": { "fal": "fal" } }
```

## Use it

`examples/fal-start-run.json` is ejected as `workflows/v1/fal-start-run/fal-start-run.json`: `POST /fal/start-run` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://fal.ai/docs/documentation/model-apis/inference/queue) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
