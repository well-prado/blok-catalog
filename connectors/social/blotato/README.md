# blotato

Publish and schedule posts on the social accounts connected to Blotato, and make its videos and images from templates.

| Node | What it does | Effects |
|---|---|---|
| `blotato/list-accounts@1` | Lists the connected social accounts, whose ids publish-post takes. `{platform?}` → `{accounts}` | none |
| `blotato/list-subaccounts@1` | Lists the pages, playlists or channels of an account: a Facebook page's id goes in publish-post's target. `{accountId}` → `{subaccounts}` | none |
| `blotato/publish-post@1` | Publishes a post on one account, now, at a time, or in the calendar's next free slot. `{accountId, platform, text, mediaUrls?, thread?, target?, scheduledAt?, nextFreeSlot?}` → `{status, postId?}` | `social.publish` |
| `blotato/get-post@1` | Tells whether a post went out, and where it is. `{postId}` → `{postId, state, url, scheduledAt, error}` | none |
| `blotato/list-scheduled@1` | Lists the posts still to go out, the soonest first. `{limit?, cursor?}` → `{posts, nextCursor}` | none |
| `blotato/cancel-scheduled@1` | Cancels a scheduled post. `{scheduleId}` → `{status}` | `social.publish` |
| `blotato/upload-media@1` | Uploads a photo or video, 10 MB at most, and answers the address publish-post takes. A file with a public address needs no upload. `{filename, contentType, contentBase64}` → `{url}` | `blotato.upload` |

Errors are the catalog's common codes (STANDARD.md), the message in Blotato's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`blotato`, provider `blotato`:

- `apiKey`: An API key (secret), from Settings > API.
- `apiBase`: Optional. Default https://backend.blotato.com/v2; the tests point it at the fake.

```bash
blokctl connection add blotato --name blotato --field apiKey=<apiKey>
```

`publish-post` publishes at once unless it has scheduledAt or nextFreeSlot. The post goes out in the background: read it with
`blotato/get-post@1`, 10 seconds apart at least. `target` holds what the platform asks for: pageId for a Facebook page, boardId for Pinterest, and so on.

## Writing twice

Blotato takes no idempotency key. So `publish-post` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "listAccounts", "node": "blotato/list-accounts@1", "inputs": { "platform": "twitter" }, "connect": { "blotato": "blotato" } }
```

```json
{ "name": "listSubaccounts", "node": "blotato/list-subaccounts@1", "inputs": { "accountId": "98433" }, "connect": { "blotato": "blotato" } }
```

```json
{ "name": "publishPost", "node": "blotato/publish-post@1", "inputs": { "accountId": "98433", "platform": "facebook", "text": "Oi", "target": { "pageId": "123" }, "scheduledAt": "2026-02-01T10:00:00-03:00" }, "connect": { "blotato": "blotato" } }
```

```json
{ "name": "getPost", "node": "blotato/get-post@1", "inputs": { "postId": "s1" }, "connect": { "blotato": "blotato" } }
```

```json
{ "name": "listScheduled", "node": "blotato/list-scheduled@1", "inputs": { "limit": 10 }, "connect": { "blotato": "blotato" } }
```

```json
{ "name": "cancelScheduled", "node": "blotato/cancel-scheduled@1", "inputs": { "scheduleId": "sch_1" }, "connect": { "blotato": "blotato" } }
```

```json
{ "name": "uploadMedia", "node": "blotato/upload-media@1", "inputs": { "filename": "a.jpg", "contentType": "image/jpeg", "contentBase64": "aGk=" }, "connect": { "blotato": "blotato" } }
```

## Use it

`examples/blotato-list-accounts.json` is ejected as `workflows/v1/blotato-list-accounts/blotato-list-accounts.json`: `POST /blotato/list-accounts` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://help.blotato.com/start-with-an-ai-agent/llm) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
