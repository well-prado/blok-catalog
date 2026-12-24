# supadata

The transcript and the numbers of any video on YouTube, TikTok, Instagram, X or Facebook, and a channel's newest videos.

| Node | What it does | Effects |
|---|---|---|
| `supadata/get-transcript@1` | Gets a video's transcript. A long video answers status processing and a jobId for get-transcript-job. `{url, language?, mode?}` → `{status, jobId?, language?, text?, segments?}` | none |
| `supadata/get-transcript-job@1` | Reads a transcript that was still being made. `{jobId}` → `{status, error?, language?, text?, segments?}` | none |
| `supadata/get-post@1` | Reads the title, author and numbers of a video or post. `{url}` → `{id, platform, type, url, title, description, author, views, likes, comments, shares, tags, createdAt}` | none |
| `supadata/list-channel-videos@1` | Lists a YouTube channel's newest videos, Shorts and lives by id. `{channel, limit?, type?}` → `{videoIds, shortIds, liveIds}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Supadata's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`supadata`, provider `supadata`:

- `apiKey`: An API key (secret).
- `apiBase`: Optional. Default https://api.supadata.ai/v1; the tests point it at the fake.

```bash
blokctl connection add supadata --name supadata --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "getTranscript", "node": "supadata/get-transcript@1", "inputs": { "url": "https://youtu.be/x", "language": "en" }, "connect": { "supadata": "supadata" } }
```

```json
{ "name": "getTranscriptJob", "node": "supadata/get-transcript-job@1", "inputs": { "jobId": "j1" }, "connect": { "supadata": "supadata" } }
```

```json
{ "name": "getPost", "node": "supadata/get-post@1", "inputs": { "url": "https://youtu.be/x" }, "connect": { "supadata": "supadata" } }
```

```json
{ "name": "listChannelVideos", "node": "supadata/list-channel-videos@1", "inputs": { "channel": "@ada", "limit": 5 }, "connect": { "supadata": "supadata" } }
```

## Use it

`examples/supadata-get-transcript.json` is ejected as `workflows/v1/supadata-get-transcript/supadata-get-transcript.json`: `POST /supadata/get-transcript` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.supadata.ai) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
