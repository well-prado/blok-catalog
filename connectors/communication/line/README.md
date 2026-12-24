# line

Messages of a LINE Official Account: send to one, to many or to all, reply, read profiles and files, and check the webhook.

| Node | What it does | Effects |
|---|---|---|
| `line/push-message@1` | Sends up to 5 messages to a user, a group or a room. A repeated step sends once. `{to, text?, messages?, silent?}` → `{status, messageIds}` | `line.send` |
| `line/multicast-message@1` | Sends up to 5 messages to up to 500 users at once. A repeated step sends once. `{to, text?, messages?, silent?}` → `{status}` | `line.send` |
| `line/broadcast-message@1` | Sends up to 5 messages to every friend of the account. A repeated step sends once. `{text?, messages?, silent?}` → `{status}` | `line.send` |
| `line/reply-message@1` | Answers a webhook's event, free of charge, within about a minute of it. `{replyToken, text?, messages?, silent?}` → `{status, messageIds?}` | `line.send` |
| `line/get-profile@1` | Reads the name and picture of a user who is a friend of the account. `{userId}` → `{userId, name, pictureUrl, statusMessage, language}` | none |
| `line/download-content@1` | Downloads the image, video, audio or file a user sent, 10 MB at most. `{messageId}` → `{contentType, size, contentBase64}` | none |
| `line/get-quota@1` | Tells how many messages the account may send this month, and how many it has sent. `{}` → `{limit, used}` | none |
| `line/verify-webhook@1` | Checks LINE's signature over the raw body and answers its events: messages, new friends, button taps. `{signature, body}` → `{events}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in LINE's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`line`, provider `line`:

- `accessToken`: A channel access token of the Messaging API channel (secret).
- `channelSecret`: The channel's secret, for verify-webhook.
- `apiBase`: Optional. Default https://api.line.me (files: https://api-data.line.me); the tests point it at the fake.

```bash
blokctl connection add line --name line --field accessToken=<accessToken>
```

A user has an id for each provider, and gets messages only after adding the account as a friend: take the id from a webhook. Replies cost
nothing; the other sends count against the month's quota. A repeated step sends once: LINE keeps the key made from it for 24 hours.

## Writing twice

LINE takes no idempotency key. So `reply-message` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "pushMessage", "node": "line/push-message@1", "inputs": { "to": "U1", "text": "Oi", "messages": [ { "type": "sticker", "packageId": "446", "stickerId": "1988" } ], "silent": true }, "connect": { "line": "line" } }
```

```json
{ "name": "multicastMessage", "node": "line/multicast-message@1", "inputs": { "to": [ "U1", "U2" ], "text": "Oi" }, "connect": { "line": "line" } }
```

```json
{ "name": "broadcastMessage", "node": "line/broadcast-message@1", "inputs": { "text": "Oi" }, "connect": { "line": "line" } }
```

```json
{ "name": "replyMessage", "node": "line/reply-message@1", "inputs": { "replyToken": "r1", "text": "Oi" }, "connect": { "line": "line" } }
```

```json
{ "name": "getProfile", "node": "line/get-profile@1", "inputs": { "userId": "U1" }, "connect": { "line": "line" } }
```

```json
{ "name": "downloadContent", "node": "line/download-content@1", "inputs": { "messageId": "m1" }, "connect": { "line": "line" } }
```

```json
{ "name": "getQuota", "node": "line/get-quota@1", "inputs": {}, "connect": { "line": "line" } }
```

```json
{ "name": "verifyWebhook", "node": "line/verify-webhook@1", "inputs": { "signature": "${request.headers.x-line-signature}", "body": "${request.rawBody}" }, "connect": { "line": "line" } }
```

## Use it

`examples/line-push-message.json` is ejected as `workflows/v1/line-push-message/line-push-message.json`: `POST /line/push-message` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.line.biz/en/reference/messaging-api/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
