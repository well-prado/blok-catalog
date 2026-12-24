# ideogram

Images with text that reads right: logos, posters and ads from a prompt, changes to a picture, and its background taken off.

| Node | What it does | Effects |
|---|---|---|
| `ideogram/generate-image@1` | Starts images from a prompt; get-generation answers them. `{prompt, count?, aspectRatio?, size?, style?, avoid?, rewritePrompt?, seed?}` → `{status, generationId?}` | `ideogram.run` |
| `ideogram/remix-image@1` | Starts new images from a picture and a prompt; get-generation answers them. `{contentBase64, prompt, weight?, count?, aspectRatio?, avoid?}` → `{status, generationId?}` | `ideogram.run` |
| `ideogram/remove-background@1` | Starts taking the background off a picture; get-generation answers the PNG. `{contentBase64}` → `{status, generationId?}` | `ideogram.run` |
| `ideogram/get-generation@1` | Tells whether the images are ready, and where they are. `{generationId}` → `{generationId, state, images, error}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Ideogram's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`ideogram`, provider `ideogram`:

- `apiKey`: An API key (secret).
- `apiBase`: Optional. Default https://api.ideogram.ai/v2; the tests point it at the fake.

```bash
blokctl connection add ideogram --name ideogram --field apiKey=<apiKey>
```

An image that does not pass Ideogram's safety check comes with `safe` false and no address, and is charged. The addresses expire: copy the
files. Every node here starts the work and answers at once: read it with `ideogram/get-generation@1`.

## Writing twice

Ideogram takes no idempotency key. So `generate-image`, `remix-image`, `remove-background` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_started"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "generateImage", "node": "ideogram/generate-image@1", "inputs": { "prompt": "a poster that says BLOK", "count": 2, "aspectRatio": "9x16", "style": "design" }, "connect": { "ideogram": "ideogram" } }
```

```json
{ "name": "remixImage", "node": "ideogram/remix-image@1", "inputs": { "contentBase64": "aGk=", "prompt": "in watercolour", "weight": 60 }, "connect": { "ideogram": "ideogram" } }
```

```json
{ "name": "removeBackground", "node": "ideogram/remove-background@1", "inputs": { "contentBase64": "aGk=" }, "connect": { "ideogram": "ideogram" } }
```

```json
{ "name": "getGeneration", "node": "ideogram/get-generation@1", "inputs": { "generationId": "g1" }, "connect": { "ideogram": "ideogram" } }
```

## Use it

`examples/ideogram-generate-image.json` is ejected as `workflows/v1/ideogram-generate-image/ideogram-generate-image.json`: `POST /ideogram/generate-image` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.ideogram.ai/v2/api-reference/images/generate/auto) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
