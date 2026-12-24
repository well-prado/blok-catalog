# youtube

Search YouTube videos, read their details and comments, and answer a comment through the YouTube Data API v3.

| Node | What it does | Effects |
|---|---|---|
| `youtube/search-videos@1` | Searches public videos by words or lists a channel's, a page at a time. A search costs 100 units of the daily quota (10,000 by default). `{query?, channelId?, order?, publishedAfter?, region?, limit?, cursor?}` → `{videos, cursor}` | none |
| `youtube/get-videos@1` | Reads up to 50 videos' details and counts. `{videoIds}` → `{videos}` | none |
| `youtube/list-comments@1` | Lists a video's top comments, newest first, a page at a time. `{videoId, limit?, cursor?}` → `{comments, cursor}` | none |
| `youtube/reply-comment@1` | Answers a comment as the connection's channel. `{commentId, text}` → `{status, id?}` | `youtube.comment` |

Errors are the catalog's common codes (STANDARD.md), the message in the YouTube Data API's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. A 403 whose reason is a rate limit is `rate_limited`, a spent daily quota `quota_exceeded`.

## Connection

`google`, provider `google`:

- `apiKey`: An API key, enough for public reads (secret). Give it or accessToken.
- `accessToken`: A Google OAuth 2.0 access token with youtube.force-ssl, needed by reply-comment (secret).
- `apiBase`: Optional. Default https://www.googleapis.com; the tests point it at the fake.

```bash
blokctl connection add google --name google 
```

## Writing twice

the YouTube Data API takes no idempotency key. So `reply-comment` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_posted"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "searchVideos", "node": "youtube/search-videos@1", "inputs": { "query": "blok" }, "connect": { "google": "google" } }
```

```json
{ "name": "getVideos", "node": "youtube/get-videos@1", "inputs": { "videoIds": [ "v1" ] }, "connect": { "google": "google" } }
```

```json
{ "name": "listComments", "node": "youtube/list-comments@1", "inputs": { "videoId": "v1" }, "connect": { "google": "google" } }
```

```json
{ "name": "replyComment", "node": "youtube/reply-comment@1", "inputs": { "commentId": "c1", "text": "Thanks!" }, "connect": { "google": "google" } }
```

## Use it

`examples/youtube-search-videos.json` is ejected as `workflows/v1/youtube-search-videos/youtube-search-videos.json`: `POST /youtube/search-videos` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.google.com/youtube/v3/docs) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
