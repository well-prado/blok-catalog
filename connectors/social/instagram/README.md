# instagram

Publish images, reels, stories and carousels on an Instagram professional account and read its media, through Meta's Instagram API.

| Node | What it does | Effects |
|---|---|---|
| `instagram/create-media@1` | Prepares an image, a reel, a story or a carousel from public URLs, and answers the container publish-media takes. Nothing shows until it is published. `{accountId, imageUrl?, videoUrl?, type?, children?, caption?, altText?, carouselItem?}` → `{id}` | `instagram.media` |
| `instagram/get-media-status@1` | Says whether a container is ready to publish. `{containerId}` → `{mediaStatus, ready}` | none |
| `instagram/publish-media@1` | Publishes a ready container. `{accountId, containerId}` → `{status, id?}` | `instagram.post` |
| `instagram/list-media@1` | Lists the account's published media, newest first, a page at a time. `{accountId, limit?, cursor?}` → `{media, cursor}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in the Instagram API's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`instagram`, provider `instagram`:

- `accessToken`: An access token with instagram_content_publish (Facebook Login) or instagram_business_content_publish (Instagram Login) (secret).
- `apiBase`: Optional. Default https://graph.facebook.com/v27.0; with Instagram Login, https://graph.instagram.com/v27.0. The tests point it at the fake.

```bash
blokctl connection add instagram --name instagram --field accessToken=<accessToken>
```

## Publishing is two steps

`create-media` makes a container and Meta fetches the file; `publish-media` publishes it once `get-media-status` answers
`FINISHED`. An image is ready at once; for a video put a `wait` between them and check the status again. A container never
published expires in 24 hours, so a repeated `create-media` shows nobody anything. An account publishes at most 100 posts
in 24 hours.

## Writing twice

the Instagram API takes no idempotency key. So `publish-media` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_posted"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createMedia", "node": "instagram/create-media@1", "inputs": { "accountId": "9001", "imageUrl": "https://example.com/a.jpg", "caption": "Hi" }, "connect": { "instagram": "instagram" } }
```

```json
{ "name": "getMediaStatus", "node": "instagram/get-media-status@1", "inputs": { "containerId": "c1" }, "connect": { "instagram": "instagram" } }
```

```json
{ "name": "publishMedia", "node": "instagram/publish-media@1", "inputs": { "accountId": "9001", "containerId": "c1" }, "connect": { "instagram": "instagram" } }
```

```json
{ "name": "listMedia", "node": "instagram/list-media@1", "inputs": { "accountId": "9001" }, "connect": { "instagram": "instagram" } }
```

## Use it

`examples/instagram-create-media.json` is ejected as `workflows/v1/instagram-create-media/instagram-create-media.json`: `POST /instagram/create-media` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.facebook.com/docs/instagram-platform/content-publishing) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
