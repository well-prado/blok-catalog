# youtube

Search YouTube videos, read their details and comments, and answer a comment through the YouTube Data API v3.

| Node | What it does | Effects |
|---|---|---|
| `youtube/search-videos@1` | Searches public videos by words or lists a channel's, a page at a time. A search costs 100 units of the daily quota (10,000 by default). `{query?, channelId?, order?, publishedAfter?, region?, limit?, cursor?}` → `{videos, cursor}` | none |
| `youtube/get-videos@1` | Reads up to 50 videos' details and counts. `{videoIds}` → `{videos}` | none |
| `youtube/list-comments@1` | Lists a video's top comments, newest first, a page at a time. `{videoId, limit?, cursor?}` → `{comments, cursor}` | none |
| `youtube/reply-comment@1` | Answers a comment as the connection's channel. `{commentId, text}` → `{status, id?}` | `youtube.comment` |
| `youtube/add-to-playlist@1` | Adds a video to a playlist, once: one already in it stays where it is. `{playlistId, videoId}` → `{itemId, added}` | `youtube.write` |
| `youtube/upload-video@1` | Uploads a video, 10 MB at most, with its title, description and tags. `{contentBase64, mimeType?, title, description?, tags?, categoryId?, privacy?, publishAt?, madeForKids?, notifySubscribers?}` → `{status, videoId?, url?}` | `youtube.write` |
| `youtube/update-video@1` | Changes a video's title, description, tags or privacy. What is not given stays. `{videoId, title?, description?, tags?, privacy?}` → `{videoId}` | `youtube.write` |
| `youtube/get-channel@1` | Reads a channel by @handle or id, or the account's own: its numbers and the playlist of its uploads. `{handle?, channelId?}` → `{channelId, title, description, handle, subscribers, views, videos, uploadsPlaylistId}` | none |
| `youtube/list-playlist-videos@1` | Lists a playlist's videos, or a channel's uploads, one page at a time. It costs 1 unit, against 100 for a search. `{playlistId, limit?, pageToken?}` → `{videos, nextPageToken}` | none |
| `youtube/create-playlist@1` | Creates a playlist. `{title, description?, privacy?}` → `{status, playlistId?}` | `youtube.write` |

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

## More steps

Writing needs `accessToken` with the scope `youtube` (or `youtube.upload`). An upload costs 1,600 of the 10,000 units a
project has a day, and Google keeps every video of a project it has not audited as `private`, whatever `privacy` says.

```json
{ "name": "addToPlaylist", "node": "youtube/add-to-playlist@1", "inputs": { "playlistId": "PL1", "videoId": "v9" }, "connect": { "google": "google" } }
```

```json
{ "name": "uploadVideo", "node": "youtube/upload-video@1", "inputs": { "contentBase64": "aGk=", "title": "Demo", "tags": [ "blok" ] }, "connect": { "google": "google" } }
```

```json
{ "name": "updateVideo", "node": "youtube/update-video@1", "inputs": { "videoId": "v1", "title": "New", "privacy": "public" }, "connect": { "google": "google" } }
```

```json
{ "name": "getChannel", "node": "youtube/get-channel@1", "inputs": { "handle": "@blok" }, "connect": { "google": "google" } }
```

```json
{ "name": "listPlaylistVideos", "node": "youtube/list-playlist-videos@1", "inputs": { "playlistId": "UU1", "limit": 5 }, "connect": { "google": "google" } }
```

```json
{ "name": "createPlaylist", "node": "youtube/create-playlist@1", "inputs": { "title": "Lessons", "privacy": "public" }, "connect": { "google": "google" } }
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add google --name google-app --field clientId=... --field clientSecret=...
blokctl connection connect google --connector youtube
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Turn on this API in the Google Cloud project of the client. While the project's consent
screen is in Testing, Google ends the sign-in after seven days: publish it, or keep it Internal to your Workspace.

## Changelog

- 0.2.1: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.2.0: `youtube/upload-video@1`, `youtube/update-video@1`, `youtube/get-channel@1`, `youtube/list-playlist-videos@1`, `youtube/create-playlist@1` and `youtube/add-to-playlist@1`.
- 0.1.0: first release.
