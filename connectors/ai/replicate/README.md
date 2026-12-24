# replicate

Run any model on Replicate (images, video, speech, language): start it, follow it, stop it, and check its webhooks.

| Node | What it does | Effects |
|---|---|---|
| `replicate/start-run@1` | Runs a model, waiting up to 60 seconds for its result if asked; get-run or a webhook brings a longer one. `{model, input, waitSeconds?, maxSeconds?, webhookUrl?}` → `{status, runId?, state?, output?, error?}` | `replicate.run` |
| `replicate/get-run@1` | Reads a run: whether it ended, and what the model made. `{runId}` → `{runId, state, output, error}` | none |
| `replicate/cancel-run@1` | Stops a run; one that has ended stays as it is. `{runId}` → `{runId, state, output, error}` | `replicate.run` |
| `replicate/verify-webhook@1` | Checks Replicate's signature over the raw body and answers the run it is about. `{signature, timestamp, id, body}` → `{eventId, runId, state, output, error}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Replicate's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`replicate`, provider `replicate`:

- `apiToken`: An API token (secret).
- `webhookSecret`: The signing key, whsec_..., of GET /v1/webhooks/default/secret, for verify-webhook.
- `apiBase`: Optional. Default https://api.replicate.com/v1; the tests point it at the fake.

```bash
blokctl connection add replicate --name replicate --field apiToken=<apiToken>
```

A model is `owner/name` for Replicate's official ones and `owner/name:version` for all the others. Its `input` is what the model's API tab
shows. Files go as addresses or data: URIs. Replicate deletes what a run made after an hour: copy it to your storage.

## Writing twice

Replicate takes no idempotency key. So `start-run` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_started"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "startRun", "node": "replicate/start-run@1", "inputs": { "model": "black-forest-labs/flux-schnell", "input": { "prompt": "a cat" }, "waitSeconds": 30, "maxSeconds": 120, "webhookUrl": "https://app.example.com/replicate" }, "connect": { "replicate": "replicate" } }
```

```json
{ "name": "getRun", "node": "replicate/get-run@1", "inputs": { "runId": "p1" }, "connect": { "replicate": "replicate" } }
```

```json
{ "name": "cancelRun", "node": "replicate/cancel-run@1", "inputs": { "runId": "p1" }, "connect": { "replicate": "replicate" } }
```

```json
{ "name": "verifyWebhook", "node": "replicate/verify-webhook@1", "inputs": { "signature": "${request.headers.webhook-signature}", "timestamp": "${request.headers.webhook-timestamp}", "id": "${request.headers.webhook-id}", "body": "${request.rawBody}" }, "connect": { "replicate": "replicate" } }
```

## Use it

`examples/replicate-start-run.json` is ejected as `workflows/v1/replicate-start-run/replicate-start-run.json`: `POST /replicate/start-run` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://replicate.com/docs/reference/http) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
