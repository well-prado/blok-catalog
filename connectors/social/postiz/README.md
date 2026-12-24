# postiz

Schedule and publish posts on the channels of Postiz, in its cloud or on your own server.

| Node | What it does | Effects |
|---|---|---|
| `postiz/list-channels@1` | Lists the connected channels, whose ids create-post takes. `{}` → `{channels}` | none |
| `postiz/create-post@1` | Publishes now, schedules or saves as a draft one post on one or more channels. `{mode, at?, channels, shortLink?}` → `{status, posts?}` | `social.publish` |
| `postiz/list-posts@1` | Lists the posts of a period, and whether each one went out. `{from, to}` → `{posts}` | none |
| `postiz/delete-post@1` | Deletes a post from Postiz, with those created with it; one already published stays on the platform. `{postId}` → `{status}` | `social.publish` |
| `postiz/find-slot@1` | Tells the next free time of a channel's calendar. `{channelId}` → `{at}` | none |
| `postiz/upload-from-url@1` | Copies a file with a public address to Postiz, for a post's images. A repeated step may copy it twice. `{url}` → `{id, url}` | `postiz.upload` |

Errors are the catalog's common codes (STANDARD.md), the message in Postiz's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`postiz`, provider `postiz`:

- `apiKey`: The organization's API key (secret), from Settings > Public API.
- `apiBase`: Your own server's, https://<host>/api/public/v1; default Postiz's cloud, https://api.postiz.com/public/v1.

```bash
blokctl connection add postiz --name postiz --field apiKey=<apiKey>
```

`settings` holds the platform's own fields, which its page in Postiz's documentation lists: for X, `{ "who_can_reply_post": "everyone" }`.
Postiz publishes on its own at the post's time; `postiz/list-posts@1` tells whether it did.

## Writing twice

Postiz takes no idempotency key. So `create-post` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "listChannels", "node": "postiz/list-channels@1", "inputs": {}, "connect": { "postiz": "postiz" } }
```

```json
{ "name": "createPost", "node": "postiz/create-post@1", "inputs": { "mode": "schedule", "at": "2026-02-01T10:00:00-03:00", "channels": [ { "channelId": "ch1", "provider": "x", "posts": [ { "text": "Oi", "images": [ { "id": "f1", "url": "https://uploads.postiz.com/a.png" } ] } ], "settings": { "who_can_reply_post": "everyone" } } ] }, "connect": { "postiz": "postiz" } }
```

```json
{ "name": "listPosts", "node": "postiz/list-posts@1", "inputs": { "from": "2026-01-01T00:00:00Z", "to": "2026-02-01T00:00:00Z" }, "connect": { "postiz": "postiz" } }
```

```json
{ "name": "deletePost", "node": "postiz/delete-post@1", "inputs": { "postId": "p1" }, "connect": { "postiz": "postiz" } }
```

```json
{ "name": "findSlot", "node": "postiz/find-slot@1", "inputs": { "channelId": "ch1" }, "connect": { "postiz": "postiz" } }
```

```json
{ "name": "uploadFromUrl", "node": "postiz/upload-from-url@1", "inputs": { "url": "https://example.com/a.png" }, "connect": { "postiz": "postiz" } }
```

## Use it

`examples/postiz-list-channels.json` is ejected as `workflows/v1/postiz-list-channels/postiz-list-channels.json`: `POST /postiz/list-channels` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.postiz.com/public-api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
