# upload-post

One post to TikTok, Instagram, YouTube, LinkedIn, Facebook, X, Threads, Pinterest and more: text, photos or a video, now or later.

| Node | What it does | Effects |
|---|---|---|
| `upload-post/publish-text@1` | Posts a text to the platforms that take one. A repeated step posts once. `{profile, platforms, text, scheduledAt?, timezone?, firstComment?, reference?, options?}` → `{status, requestId, jobId}` | `social.publish` |
| `upload-post/publish-photos@1` | Posts photos from public addresses, a carousel when there are many. A repeated step posts once. `{profile, platforms, photoUrls, title?, description?, scheduledAt?, timezone?, firstComment?, reference?, options?}` → `{status, requestId, jobId}` | `social.publish` |
| `upload-post/publish-video@1` | Posts a video from a public address. A repeated step posts once. `{profile, platforms, videoUrl, title?, description?, scheduledAt?, timezone?, firstComment?, reference?, options?}` → `{status, requestId, jobId}` | `social.publish` |
| `upload-post/get-status@1` | Tells how a post went, platform by platform. `{requestId?, jobId?}` → `{state, finished, reference, results}` | none |
| `upload-post/cancel-scheduled@1` | Cancels a post that is still scheduled. `{jobId}` → `{status}` | `social.publish` |
| `upload-post/list-profiles@1` | Lists the profiles and the social accounts connected to each. `{}` → `{profiles}` | none |
| `upload-post/verify-webhook@1` | Checks Upload-Post's signature over the raw body and answers how a post went on one platform. `{signature, timestamp, body}` → `{type, requestId, jobId, reference, profile, platform, success, url, error, event}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Upload-Post's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`upload-post`, provider `upload-post`:

- `apiKey`: An API key (secret).
- `webhookSecret`: The signing secret, whsec_..., of the notifications page, for verify-webhook.
- `apiBase`: Optional. Default https://api.upload-post.com; the tests point it at the fake.

```bash
blokctl connection add upload-post --name upload-post --field apiKey=<apiKey>
```

Connect the social accounts to a profile at Upload-Post first; a platform the profile lacks is skipped, and get-status says so.
Every post runs in the background: read it with `upload-post/get-status@1`, or take the webhook. A repeated step posts once.

## Steps

```json
{ "name": "publishText", "node": "upload-post/publish-text@1", "inputs": { "profile": "loja", "platforms": [ "x", "linkedin" ], "text": "Oi", "reference": "order-1", "options": { "linkedin_title": "Olá" } }, "connect": { "upload-post": "upload-post" } }
```

```json
{ "name": "publishPhotos", "node": "upload-post/publish-photos@1", "inputs": { "profile": "loja", "platforms": [ "instagram" ], "photoUrls": [ "https://example.com/a.jpg" ], "title": "Novo", "scheduledAt": "2026-02-01T10:00:00", "timezone": "America/Sao_Paulo" }, "connect": { "upload-post": "upload-post" } }
```

```json
{ "name": "publishVideo", "node": "upload-post/publish-video@1", "inputs": { "profile": "loja", "platforms": [ "tiktok", "youtube" ], "videoUrl": "https://example.com/a.mp4", "title": "Novo", "firstComment": "Link na bio" }, "connect": { "upload-post": "upload-post" } }
```

```json
{ "name": "getStatus", "node": "upload-post/get-status@1", "inputs": { "requestId": "q1" }, "connect": { "upload-post": "upload-post" } }
```

```json
{ "name": "cancelScheduled", "node": "upload-post/cancel-scheduled@1", "inputs": { "jobId": "j1" }, "connect": { "upload-post": "upload-post" } }
```

```json
{ "name": "listProfiles", "node": "upload-post/list-profiles@1", "inputs": {}, "connect": { "upload-post": "upload-post" } }
```

```json
{ "name": "verifyWebhook", "node": "upload-post/verify-webhook@1", "inputs": { "signature": "${request.headers.x-upload-post-signature}", "timestamp": "${request.headers.x-upload-post-timestamp}", "body": "${request.rawBody}" }, "connect": { "upload-post": "upload-post" } }
```

## Use it

`examples/upload-post-publish-text.json` is ejected as `workflows/v1/upload-post-publish-text/upload-post-publish-text.json`: `POST /upload-post/publish-text` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.upload-post.com/api/reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
