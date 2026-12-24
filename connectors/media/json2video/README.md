# json2video

Videos from a JSON of scenes, and whole narrated reels from an idea or a script, with voice, pictures and subtitles.

| Node | What it does | Effects |
|---|---|---|
| `json2video/create-movie@1` | Starts a video from its scenes, or from a template and its variables; get-movie answers the file. `{movie?, templateId?, variables?, webhookUrl?, data?}` → `{status, movieId?}` | `json2video.run` |
| `json2video/get-movie@1` | Tells whether a movie is ready, and where its file is. `{movieId}` → `{movieId, state, url, thumbnailUrl, durationSeconds, error, data}` | none |
| `json2video/create-reel@1` | Makes a whole narrated reel of up to 90 seconds from an idea or a script; get-reel answers the file. `{idea?, script?, type?, format?, lengthSeconds?, language?, voice?, photos?, webhookUrl?, data?}` → `{reelId, state}` | `json2video.run` |
| `json2video/get-reel@1` | Tells whether a reel is ready, and where its file is. `{reelId}` → `{reelId, state, title, url, error}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in JSON2Video's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`json2video`, provider `json2video`:

- `apiKey`: An API key (secret).
- `apiBase`: Optional. Default https://api.json2video.com/v2; the tests point it at the fake.

```bash
blokctl connection add json2video --name json2video --field apiKey=<apiKey>
```

A movie lives 7 days at JSON2Video and a reel 30: copy the file. Its webhooks are not signed: take the id they bring and read the movie or
the reel again. JSON2Video asks for 5 seconds or more between two reads.

## Writing twice

JSON2Video takes no idempotency key. So `create-movie` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_started"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createMovie", "node": "json2video/create-movie@1", "inputs": { "movie": { "resolution": "full-hd", "scenes": [ { "elements": [ { "type": "text", "text": "Hi" } ] } ] }, "webhookUrl": "https://app.example.com/movie", "data": { "order": 1 } }, "connect": { "json2video": "json2video" } }
```

```json
{ "name": "getMovie", "node": "json2video/get-movie@1", "inputs": { "movieId": "JkGxEoPRF9EgRb32" }, "connect": { "json2video": "json2video" } }
```

```json
{ "name": "createReel", "node": "json2video/create-reel@1", "inputs": { "idea": "Why octopuses are smart", "lengthSeconds": 30, "language": "en" }, "connect": { "json2video": "json2video" } }
```

```json
{ "name": "getReel", "node": "json2video/get-reel@1", "inputs": { "reelId": "r_1" }, "connect": { "json2video": "json2video" } }
```

## Use it

`examples/json2video-create-movie.json` is ejected as `workflows/v1/json2video-create-movie/json2video-create-movie.json`: `POST /json2video/create-movie` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://json2video.com/docs/v2/reference/api-endpoints) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
