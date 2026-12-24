# evolution-api

WhatsApp through your own Evolution API server: text and files, numbers, groups, the messages it keeps, and its webhook.

| Node | What it does | Effects |
|---|---|---|
| `evolution-api/send-text@1` | Sends a WhatsApp text. `{instance, number, text, replyTo?, linkPreview?, typingMs?}` → `{status, messageId?, chatId?}` | `whatsapp.send` |
| `evolution-api/send-media@1` | Sends an image, a video, a document or a voice message. `{instance, number, kind, url?, contentBase64?, contentType, fileName?, caption?}` → `{status, messageId?, chatId?}` | `whatsapp.send` |
| `evolution-api/check-numbers@1` | Tells which numbers have WhatsApp. `{instance, numbers}` → `{numbers}` | none |
| `evolution-api/create-instance@1` | Creates an instance, for one more WhatsApp number; get-qr-code connects its phone. `{instance, ignoreGroups?, alwaysOnline?}` → `{instance, instanceId}` | `whatsapp.instance` |
| `evolution-api/get-instance@1` | Tells whether an instance is connected to its phone. `{instance}` → `{instance, connected, state}` | none |
| `evolution-api/get-qr-code@1` | Starts an instance's connection and answers the QR code its phone reads, or a code to type. `{instance, number?}` → `{connected, qrDataUrl, qrText, pairingCode}` | `whatsapp.instance` |
| `evolution-api/set-webhook@1` | Says where the server sends an instance's events, with the connection's webhookSecret in a header. `{instance, url, events?, withFiles?}` → `{status}` | `whatsapp.instance` |
| `evolution-api/list-messages@1` | Lists the messages the server keeps of a chat, the newest first. `{instance, chatId, limit?, page?}` → `{messages, total, pages}` | none |
| `evolution-api/list-groups@1` | Lists the groups the number is in. `{instance}` → `{groups}` | none |
| `evolution-api/download-media@1` | Downloads the file of a message the server keeps, 10 MB at most. `{instance, messageId}` → `{fileName, contentType, contentBase64}` | none |
| `evolution-api/verify-webhook@1` | Checks that an event comes from your server (the secret set-webhook gave it) and answers it, without the server's key. `{secret, body}` → `{type, instance, chatId, messageId, fromMe, name, text, data}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Evolution API's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`evolution-api`, provider `evolution-api`:

- `serverUrl`: Your server's URL.
- `apiKey`: The server's AUTHENTICATION_API_KEY, or an instance's own token (secret).
- `webhookSecret`: A text you choose: set-webhook has the server send it, and verify-webhook wants it.

```bash
blokctl connection add evolution-api --name evolution-api --field serverUrl=<serverUrl> --field apiKey=<apiKey>
```

Made for Evolution API v2. From 2.4 on a server also needs its maker's activation; without it the calls answer `forbidden`.
The server's own WhatsApp session is unofficial (WhatsApp Web): Meta may block a number that sends in bulk. For the official API use `whatsapp-cloud`.
The webhook's body carries the server's key, so `verify-webhook` leaves it out: never store `${request.body}` whole.

## Writing twice

Evolution API takes no idempotency key. So `send-text`, `send-media` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "sendText", "node": "evolution-api/send-text@1", "inputs": { "instance": "loja", "number": "5511999999999", "text": "Oi", "replyTo": "M0", "typingMs": 500 }, "connect": { "evolution-api": "evolution-api" } }
```

```json
{ "name": "sendMedia", "node": "evolution-api/send-media@1", "inputs": { "instance": "loja", "number": "5511999999999", "kind": "document", "contentBase64": "data:application/pdf;base64,aGk=", "contentType": "application/pdf", "fileName": "nota.pdf", "caption": "Sua nota" }, "connect": { "evolution-api": "evolution-api" } }
```

```json
{ "name": "checkNumbers", "node": "evolution-api/check-numbers@1", "inputs": { "instance": "loja", "numbers": [ "5511999999999" ] }, "connect": { "evolution-api": "evolution-api" } }
```

```json
{ "name": "createInstance", "node": "evolution-api/create-instance@1", "inputs": { "instance": "loja", "ignoreGroups": true }, "connect": { "evolution-api": "evolution-api" } }
```

```json
{ "name": "getInstance", "node": "evolution-api/get-instance@1", "inputs": { "instance": "loja" }, "connect": { "evolution-api": "evolution-api" } }
```

```json
{ "name": "getQrCode", "node": "evolution-api/get-qr-code@1", "inputs": { "instance": "loja" }, "connect": { "evolution-api": "evolution-api" } }
```

```json
{ "name": "setWebhook", "node": "evolution-api/set-webhook@1", "inputs": { "instance": "loja", "url": "https://app.example.com/whatsapp" }, "connect": { "evolution-api": "evolution-api" } }
```

```json
{ "name": "listMessages", "node": "evolution-api/list-messages@1", "inputs": { "instance": "loja", "chatId": "5511999999999@s.whatsapp.net", "limit": 5 }, "connect": { "evolution-api": "evolution-api" } }
```

```json
{ "name": "listGroups", "node": "evolution-api/list-groups@1", "inputs": { "instance": "loja" }, "connect": { "evolution-api": "evolution-api" } }
```

```json
{ "name": "downloadMedia", "node": "evolution-api/download-media@1", "inputs": { "instance": "loja", "messageId": "M1" }, "connect": { "evolution-api": "evolution-api" } }
```

```json
{ "name": "verifyWebhook", "node": "evolution-api/verify-webhook@1", "inputs": { "secret": "${request.headers.x-webhook-secret}", "body": "${request.rawBody}" }, "connect": { "evolution-api": "evolution-api" } }
```

## Use it

`examples/evolution-api-send-text.json` is ejected as `workflows/v1/evolution-api-send-text/evolution-api-send-text.json`: `POST /evolution-api/send-text` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://doc.evolution-api.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
