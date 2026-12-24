# runway

Videos and images from a text or a picture with Runway's API: Gen-4.5, Veo, Kling, Seedance, GPT Image and others.

| Node | What it does | Effects |
|---|---|---|
| `runway/start-video@1` | Starts a video from a text, or from a picture that becomes its first frame; get-task answers it. `{model, prompt?, imageUrl?, ratio?, durationSeconds?, options?}` → `{status, taskId?, credits?}` | `runway.run` |
| `runway/start-image@1` | Starts an image from a text, with reference pictures if given; get-task answers it. `{model, prompt, ratio?, referenceImageUrls?, options?}` → `{status, taskId?, credits?}` | `runway.run` |
| `runway/get-task@1` | Tells how far a video or image is, and where its files are when it ends. `{taskId}` → `{taskId, state, progress, files, error, errorCode}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Runway's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`runway`, provider `runway`:

- `apiKey`: An API key (secret), key_..., of Runway's developer portal.
- `apiBase`: Optional. Default https://api.dev.runwayml.com; the tests point it at the fake.

```bash
blokctl connection add runway --name runway --field apiKey=<apiKey>
```

Each model takes its own ratios, lengths and extras: https://docs.dev.runwayml.com/api lists them, and `options` carries what has no field
here. Runway has no webhook: read the task again with a `wait` between two reads. The addresses it answers expire within two days.

## Writing twice

Runway takes no idempotency key. So `start-video`, `start-image` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_started"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "startVideo", "node": "runway/start-video@1", "inputs": { "model": "gen4.5", "prompt": "a cat jumps", "ratio": "1280:720", "durationSeconds": 5, "options": { "seed": 7 } }, "connect": { "runway": "runway" } }
```

```json
{ "name": "startImage", "node": "runway/start-image@1", "inputs": { "model": "gen4_image", "prompt": "a cat", "ratio": "1024:1024", "referenceImageUrls": [ "https://example.com/a.png" ] }, "connect": { "runway": "runway" } }
```

```json
{ "name": "getTask", "node": "runway/get-task@1", "inputs": { "taskId": "t1" }, "connect": { "runway": "runway" } }
```

## Use it

`examples/runway-start-video.json` is ejected as `workflows/v1/runway-start-video/runway-start-video.json`: `POST /runway/start-video` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.dev.runwayml.com/api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
