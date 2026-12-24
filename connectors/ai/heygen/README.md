# heygen

Videos of a talking avatar or photo from a script, and videos translated with the speaker's own voice.

| Node | What it does | Effects |
|---|---|---|
| `heygen/create-video@1` | Makes a video of an avatar, or of a person in a photo, saying a script or an audio; get-video answers it when ready. `{avatarId?, imageUrl?, script?, audioUrl?, voiceId?, title?, aspectRatio?, resolution?, backgroundColor?, engine?, captions?, webhookUrl?, reference?}` → `{videoId}` | `heygen.run` |
| `heygen/get-video@1` | Tells whether a video is ready, and where its files are. `{videoId}` → `{videoId, state, videoUrl, thumbnailUrl, subtitleUrl, durationSeconds, error}` | none |
| `heygen/translate-video@1` | Translates a video, with the speaker's voice and lips; get-translation answers each language. `{videoUrl, languages, title?, mode?, audioOnly?, webhookUrl?, reference?}` → `{translationIds}` | `heygen.run` |
| `heygen/get-translation@1` | Tells whether a translated video is ready, and where it is. `{translationId}` → `{translationId, state, language, videoUrl, audioUrl, subtitleUrl, error}` | none |
| `heygen/list-avatars@1` | Lists the avatars' looks create-video takes, yours or HeyGen's. `{ownership?, type?, limit?, cursor?}` → `{avatars, cursor}` | none |
| `heygen/list-voices@1` | Lists HeyGen's voices, or your clones, by language and style. `{type?, language?, locale?, gender?, query?, limit?, cursor?}` → `{voices, cursor}` | none |
| `heygen/verify-webhook@1` | Checks the signature of a call to a webhook endpoint registered at HeyGen, and answers its event. `{signature, body}` → `{type, videoId, videoUrl, reference, data}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in HeyGen's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`heygen`, provider `heygen`:

- `apiKey`: An API key (secret), from Settings, API.
- `webhookSecret`: The secret HeyGen answers when the webhook endpoint is created, for verify-webhook.
- `apiBase`: Optional. Default https://api.heygen.com/v3; the tests point it at the fake.

```bash
blokctl connection add heygen --name heygen --field apiKey=<apiKey>
```

HeyGen keeps the step's key for 24 hours, so a step that runs again gets the same video and is charged once. Its video addresses expire:
read the video again, or copy the file. HeyGen documents a signature only for the endpoints registered with POST /v3/webhooks/endpoints: when
a video's own `webhookUrl` is called, take the id and read the video again.

## Steps

```json
{ "name": "createVideo", "node": "heygen/create-video@1", "inputs": { "avatarId": "look_1", "script": "Hi, Ana!", "voiceId": "voice_1", "aspectRatio": "9:16", "backgroundColor": "#ffffff" }, "connect": { "heygen": "heygen" } }
```

```json
{ "name": "getVideo", "node": "heygen/get-video@1", "inputs": { "videoId": "v1" }, "connect": { "heygen": "heygen" } }
```

```json
{ "name": "translateVideo", "node": "heygen/translate-video@1", "inputs": { "videoUrl": "https://example.com/a.mp4", "languages": [ "Spanish" ], "mode": "precision" }, "connect": { "heygen": "heygen" } }
```

```json
{ "name": "getTranslation", "node": "heygen/get-translation@1", "inputs": { "translationId": "t1" }, "connect": { "heygen": "heygen" } }
```

```json
{ "name": "listAvatars", "node": "heygen/list-avatars@1", "inputs": { "ownership": "public", "limit": 20 }, "connect": { "heygen": "heygen" } }
```

```json
{ "name": "listVoices", "node": "heygen/list-voices@1", "inputs": { "language": "pt", "limit": 10 }, "connect": { "heygen": "heygen" } }
```

```json
{ "name": "verifyWebhook", "node": "heygen/verify-webhook@1", "inputs": { "signature": "${request.headers.signature}", "body": "${request.rawBody}" }, "connect": { "heygen": "heygen" } }
```

## Use it

`examples/heygen-create-video.json` is ejected as `workflows/v1/heygen-create-video/heygen-create-video.json`: `POST /heygen/create-video` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.heygen.com/docs/quick-start) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
