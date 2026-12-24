# waha

WhatsApp through your own WAHA server: text and files, numbers, chats and groups, its session, and its signed webhook.

| Node | What it does | Effects |
|---|---|---|
| `waha/send-text@1` | Sends a WhatsApp text. `{session?, chatId, text, replyTo?, linkPreview?}` → `{status, messageId?}` | `whatsapp.send` |
| `waha/send-media@1` | Sends an image, a video, a voice message or a document. `{session?, chatId, kind, url?, contentBase64?, contentType, fileName?, caption?, convert?}` → `{status, messageId?}` | `whatsapp.send` |
| `waha/check-number@1` | Tells whether a number has WhatsApp, and its chat's id. `{session?, number}` → `{exists, chatId}` | none |
| `waha/start-session@1` | Starts a session, creating it if needed, with the address that gets its events, signed. `{session?, webhookUrl?, events?}` → `{session, state}` | `whatsapp.session` |
| `waha/get-session@1` | Tells whether a session is connected, and to which number. `{session?}` → `{session, state, connected, chatId, name}` | none |
| `waha/get-qr-code@1` | Answers the QR code a session's phone reads; conflict when the session does not wait for one. `{session?}` → `{qrText}` | none |
| `waha/list-messages@1` | Lists a chat's messages, the newest first. `{session?, chatId, limit?}` → `{messages}` | none |
| `waha/mark-seen@1` | Marks a chat's messages as read. `{session?, chatId}` → `{status}` | `whatsapp.send` |
| `waha/verify-webhook@1` | Checks WAHA's signature over the raw body and answers the message or event it brings. `{signature, body}` → `{eventId, type, session, chatId, messageId, fromMe, text, payload}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in WAHA's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`waha`, provider `waha`:

- `serverUrl`: Your server's URL.
- `apiKey`: The server's WAHA_API_KEY (secret).
- `webhookSecret`: A text you choose: start-session has the server sign its webhook with it, and verify-webhook checks it.

```bash
blokctl connection add waha --name waha --field serverUrl=<serverUrl> --field apiKey=<apiKey>
```

A session is one WhatsApp number. `start-session`, then `get-qr-code` for its phone to read; from then on `get-session` answers WORKING.
It is an unofficial session (WhatsApp Web): Meta may block a number that sends in bulk. For the official API use `whatsapp-cloud`.

## Writing twice

WAHA takes no idempotency key. So `send-text`, `send-media` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "sendText", "node": "waha/send-text@1", "inputs": { "chatId": "5511999999999@c.us", "text": "Oi", "linkPreview": false }, "connect": { "waha": "waha" } }
```

```json
{ "name": "sendMedia", "node": "waha/send-media@1", "inputs": { "chatId": "5511999999999@c.us", "kind": "document", "url": "https://example.com/nota.pdf", "contentType": "application/pdf", "fileName": "nota.pdf", "caption": "Sua nota" }, "connect": { "waha": "waha" } }
```

```json
{ "name": "checkNumber", "node": "waha/check-number@1", "inputs": { "number": "5511999999999" }, "connect": { "waha": "waha" } }
```

```json
{ "name": "startSession", "node": "waha/start-session@1", "inputs": { "session": "loja" }, "connect": { "waha": "waha" } }
```

```json
{ "name": "getSession", "node": "waha/get-session@1", "inputs": {}, "connect": { "waha": "waha" } }
```

```json
{ "name": "getQrCode", "node": "waha/get-qr-code@1", "inputs": {}, "connect": { "waha": "waha" } }
```

```json
{ "name": "listMessages", "node": "waha/list-messages@1", "inputs": { "chatId": "5511999999999@c.us", "limit": 5 }, "connect": { "waha": "waha" } }
```

```json
{ "name": "markSeen", "node": "waha/mark-seen@1", "inputs": { "chatId": "5511999999999@c.us" }, "connect": { "waha": "waha" } }
```

```json
{ "name": "verifyWebhook", "node": "waha/verify-webhook@1", "inputs": { "signature": "${request.headers.x-webhook-hmac}", "body": "${request.rawBody}" }, "connect": { "waha": "waha" } }
```

## Use it

`examples/waha-send-text.json` is ejected as `workflows/v1/waha-send-text/waha-send-text.json`: `POST /waha/send-text` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://waha.devlike.pro/docs/overview/introduction/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
