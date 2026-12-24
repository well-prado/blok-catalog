# creatomate

Videos and images from a template, with your texts, pictures and clips in place of its own.

| Node | What it does | Effects |
|---|---|---|
| `creatomate/create-render@1` | Starts a video or image from a template, or from a RenderScript of your own; get-render answers the file. `{templateId?, modifications?, source?, scale?, webhookUrl?, reference?}` → `{status, renderId?, problems?}` | `creatomate.run` |
| `creatomate/get-render@1` | Tells whether a render is ready, and where its file is. `{renderId}` → `{renderId, state, url, width, height, durationSeconds, error, reference}` | none |
| `creatomate/list-templates@1` | Lists the project's templates. `{tags?}` → `{templates}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Creatomate's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`creatomate`, provider `creatomate`:

- `apiKey`: A project's API key (secret), from Project Settings.
- `apiBase`: Optional. Default https://api.creatomate.com/v2; the tests point it at the fake.

```bash
blokctl connection add creatomate --name creatomate --field apiKey=<apiKey>
```

Creatomate does not sign its webhook: take the id it brings and read the render with `creatomate/get-render@1`. A file lives 30 days.

## Writing twice

Creatomate takes no idempotency key. So `create-render` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_started"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createRender", "node": "creatomate/create-render@1", "inputs": { "templateId": "tpl_1", "modifications": { "Title": "Hi" }, "scale": 0.5, "reference": "order-1" }, "connect": { "creatomate": "creatomate" } }
```

```json
{ "name": "getRender", "node": "creatomate/get-render@1", "inputs": { "renderId": "rd1" }, "connect": { "creatomate": "creatomate" } }
```

```json
{ "name": "listTemplates", "node": "creatomate/list-templates@1", "inputs": { "tags": [ "reels" ] }, "connect": { "creatomate": "creatomate" } }
```

## Use it

`examples/creatomate-create-render.json` is ejected as `workflows/v1/creatomate-create-render/creatomate-create-render.json`: `POST /creatomate/create-render` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://creatomate.com/docs/api/reference/introduction) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
