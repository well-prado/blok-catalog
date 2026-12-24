# imgbb

Put an image on a public address, for the services that only take a link.

| Node | What it does | Effects |
|---|---|---|
| `imgbb/upload-image@1` | Uploads an image, or copies one from an address, and answers its public address. `{contentBase64?, imageUrl?, name?, expiresInSeconds?}` → `{status, imageId?, url?, pageUrl?, thumbnailUrl?, deleteUrl?}` | `imgbb.write` |

Errors are the catalog's common codes (STANDARD.md), the message in ImgBB's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`imgbb`, provider `imgbb`:

- `apiKey`: An API key (secret), from api.imgbb.com.
- `apiBase`: Optional. Default https://api.imgbb.com/1; the tests point it at the fake.

```bash
blokctl connection add imgbb --name imgbb --field apiKey=<apiKey>
```

Whoever has the address sees the image: do not send private pictures. Set `expiresInSeconds` for one that only has to last until another
service has read it.

## Writing twice

ImgBB takes no idempotency key. So `upload-image` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "uploadImage", "node": "imgbb/upload-image@1", "inputs": { "contentBase64": "data:image/gif;base64,R0lGOD", "name": "cat", "expiresInSeconds": 600 }, "connect": { "imgbb": "imgbb" } }
```

## Use it

`examples/imgbb-upload-image.json` is ejected as `workflows/v1/imgbb-upload-image/imgbb-upload-image.json`: `POST /imgbb/upload-image` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://api.imgbb.com/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
