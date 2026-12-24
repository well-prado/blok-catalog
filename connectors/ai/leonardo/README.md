# leonardo

Images, videos and audio with the models of Leonardo.Ai: Lucid, Phoenix, FLUX, Kling, Seedance and others.

| Node | What it does | Effects |
|---|---|---|
| `leonardo/start-generation@1` | Starts images, a video or audio with a model; get-generation answers the files. `{model, prompt, width?, height?, quantity?, parameters?, public?}` → `{status, generationId?, costUsd?}` | `leonardo.run` |
| `leonardo/get-generation@1` | Tells whether a generation is ready, and where its files are. `{generationId}` → `{generationId, state, files}` | none |
| `leonardo/list-models@1` | Lists the models the API takes, with the JSON Schema of each one's parameters. `{}` → `{models}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Leonardo.Ai's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`leonardo`, provider `leonardo`:

- `apiKey`: A production API key (secret).
- `apiBase`: Optional. Default https://cloud.leonardo.ai/api/rest; the tests point it at the fake.

```bash
blokctl connection add leonardo --name leonardo --field apiKey=<apiKey>
```

Each model has its own `parameters`: `leonardo/list-models@1` answers them, and so do the model pages of Leonardo's guide. Leonardo calls a
webhook only if the API key was made with one.

## Writing twice

Leonardo.Ai takes no idempotency key. So `start-generation` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_started"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "startGeneration", "node": "leonardo/start-generation@1", "inputs": { "model": "flux-schnell", "prompt": "a cat", "width": 1024, "height": 1024, "quantity": 1, "parameters": { "seed": 7 } }, "connect": { "leonardo": "leonardo" } }
```

```json
{ "name": "getGeneration", "node": "leonardo/get-generation@1", "inputs": { "generationId": "g1" }, "connect": { "leonardo": "leonardo" } }
```

```json
{ "name": "listModels", "node": "leonardo/list-models@1", "inputs": {}, "connect": { "leonardo": "leonardo" } }
```

## Use it

`examples/leonardo-start-generation.json` is ejected as `workflows/v1/leonardo-start-generation/leonardo-start-generation.json`: `POST /leonardo/start-generation` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.leonardo.ai/docs/getting-started) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
