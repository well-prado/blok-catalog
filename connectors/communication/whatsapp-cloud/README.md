# whatsapp-cloud

Sends WhatsApp texts, templates, media, buttons and lists, downloads what people send, marks messages read and verifies
webhooks through Meta's WhatsApp Business Cloud API (Graph API), over plain `fetch`.

| Node | What it does | Effects |
|---|---|---|
| `whatsapp-cloud/send-text@1` | A text message: `{to, body, previewUrl?}` → `{status: "sent", to, waId, messageId}`. Reaches only someone who wrote in the last 24 hours | `whatsapp.send` |
| `whatsapp-cloud/send-template@1` | An approved template: `{to, name, language, components?}` → `{status: "sent", to, waId, messageId}`. The only way to open a conversation | `whatsapp.send` |
| `whatsapp-cloud/mark-read@1` | Marks an incoming message read: `{messageId}` → `{status: "read", messageId}` | `whatsapp.read` |
| `whatsapp-cloud/verify-webhook@1` | Checks `X-Hub-Signature-256` against the raw body: `{body, signature}` → `{status: "valid"}`; else `invalid_signature` | none |
| `whatsapp-cloud/read-webhook@1` | The same check, and answers what the webhook carries as flat lists: `{body, signature}` → `{messages, statuses}` | none |
| `whatsapp-cloud/send-media@1` | Sends an image, video, audio, document or sticker, by public URL or by the id of upload-media. `{to, type, url?, mediaId?, caption?, filename?, replyTo?}` → `{status, messageId?}` | `whatsapp-cloud.send` |
| `whatsapp-cloud/send-interactive@1` | Sends a text with up to 3 buttons, or with a list of up to 10 choices. `{to, body, buttons?, list?, header?, footer?, replyTo?}` → `{status, messageId?}` | `whatsapp-cloud.send` |
| `whatsapp-cloud/send-reaction@1` | Reacts to a message with an emoji. An empty one takes the reaction off. `{to, messageId, emoji}` → `{messageId}` | `whatsapp-cloud.send` |
| `whatsapp-cloud/send-location@1` | Sends a point on the map, with a name and an address. `{to, latitude, longitude, name?, address?}` → `{status, messageId?}` | `whatsapp-cloud.send` |
| `whatsapp-cloud/upload-media@1` | Uploads a file, 10 MB at most, and answers the id send-media takes. WhatsApp keeps it 30 days. `{contentBase64, mimeType, filename?}` → `{mediaId}` | `whatsapp-cloud.write` |
| `whatsapp-cloud/get-media@1` | Downloads a file somebody sent, 10 MB at most, by the id in the webhook. `{mediaId}` → `{contentBase64, mimeType, size}` | none |
| `whatsapp-cloud/confirm-webhook@1` | Answers the request Meta makes to a webhook's address before it uses it: checks its verify token and gives the challenge back. `{query}` → `{$http}` | none |

The three nodes that call the Cloud API answer the catalog's common error codes (`STANDARD.md`), picked by Graph's
HTTP status and error code (`nodes/v1/whatsapp-cloud/lib/graph.ts`), in Meta's words:

| code | Graph says |
|---|---|
| `invalid_input` | #100, #131008, #131009, #132000 and any other 4xx: a bad or missing parameter. A blank `to`, `body`, template `name`/`language` or `messageId` is refused before any request |
| `unauthorized` | 401, #190: a wrong or expired token (Graph quotes a malformed token; the nodes cut it out) |
| `forbidden` | 403, #3, #10, #200–#299: a permission the token lacks |
| `not_found` | 404, #132001 (`Template name does not exist in the translation`), an unknown phone number id (#100, subcode 33) |
| `provider_rejected` | Meta's rules: #131030 (recipient not in the allowed list), #131047 (the 24-hour window closed), #131026, #131049–#131051, #368, #131042 (billing) |
| `conflict` | 409 |
| `rate_limited` (retryable) | 429, or a throttling code (#4, #80007, #130429, #131048, #131056), which mostly arrive as HTTP 400 |
| `upstream_unavailable` (retryable) | a refused or dropped connection, a 5xx, #1, #2, #131000, #131016. For a send, the message may have gone out |
| `timeout` | no answer in 10 s. For a send the message may have gone out; retryable for `mark-read`, which is idempotent |

None declares `chat/post@1` or `sms/send@1`: the sends require `to` (and `body`, or a template), which those
interfaces do not have in that shape.

## Example step

```json
{
  "name": "reply",
  "node": "whatsapp-cloud/send-text@1",
  "inputs": { "to": "${request.body.phone}", "body": "Your order ${order.id} shipped" },
  "connect": { "whatsapp": "whatsapp" }
}
```

```json
{
  "name": "open",
  "node": "whatsapp-cloud/send-template@1",
  "inputs": {
    "to": "${request.body.phone}",
    "name": "order_update",
    "language": "pt_BR",
    "components": [{ "type": "body", "parameters": [{ "type": "text", "text": "${order.id}" }] }]
  },
  "connect": { "whatsapp": "whatsapp" }
}
```

```json
{ "name": "seen", "node": "whatsapp-cloud/mark-read@1", "inputs": { "messageId": "${event.messageId}" }, "connect": { "whatsapp": "whatsapp" } }
```

```json
{
  "name": "verify",
  "node": "whatsapp-cloud/verify-webhook@1",
  "inputs": { "body": "${job.rawBody}", "signature": "${job.signature}" },
  "connect": { "whatsapp": "whatsapp" }
}
```

`sent` means Meta accepted the message. Whether it was delivered (or failed, e.g. outside the 24-hour window) arrives
later as a status webhook carrying the same `messageId`.

## Connection

`whatsapp`, provider `whatsapp-cloud`:

- `accessToken`: a system user token with `whatsapp_business_messaging`. It travels only in the `Authorization`
  header; Graph sometimes quotes a malformed token back in its error, and the nodes cut it out of their messages.
- `phoneNumberId`: the business number's id (WhatsApp Manager, API Setup), not the number.
- `appSecret`: the Meta app's secret, needed only by `verify-webhook`.
- `apiBase` (optional): the Graph base with its version, or the fake. Default `https://graph.facebook.com/v27.0`.

```bash
blokctl connection add whatsapp-cloud --name whatsapp --field accessToken=<token> --field phoneNumberId=<id>
```

## Sending twice

The Cloud API takes no idempotency key and cannot be asked whether a message went out. So the send nodes act only
when `ctx.stepStarts` is 1. A step that has started before (a crash or a timeout after it began) sends nothing and
answers `{"status": "maybe_sent", "to"}`: the workflow decides whether a possible duplicate is worth a second send.
`mark-read` acts every time: a second read receipt changes nothing.

## Verifying webhooks

Meta signs each webhook with `X-Hub-Signature-256: sha256=<hex HMAC-SHA256 of the raw body, keyed by the app
secret>`. `verify-webhook` compares it in constant time, but it needs the body as the exact text that arrived: a BLOK
`http` trigger parses a JSON body into an object, and this node refuses an object (`invalid_input`), since a
re-serialized JSON would not match. For Meta's webhooks straight into a BLOK route, use the trigger's own
`"signature": { "scheme": "github", "secret": "<env var with the app secret>" }`, which checks the same header on the
raw bytes; use this node where you hold the raw text (a queued or forwarded payload).

## Use it

`examples/whatsapp-send-text.json` is ejected as `workflows/v1/whatsapp-send-text/whatsapp-send-text.json`: `POST
/whatsapp/send` for a signed-in caller, rate limited, every error code given a status. It passes `blokctl check`.

## Fake and tests

`fake/server.ts` is the Cloud API's `/<version>/<phoneNumberId>/messages` on `kit/fake-http.ts`, answering in Graph's
error shape: a wrong token answers 401 #190 quoting it, another phone number id 400 #100, recipient `15550000404`
400 #131030, any template but `hello_world`/`en_US` 404 #132001, a `message_id` without `wamid.` 400 #100. A test
scripts 429, throttling codes, 5xx or a dropped connection. `signWebhook` signs a body as Meta does, with WebCrypto.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints the apiBase, token and phone number id to bind
```

Each contract has a `<node>.test.json` beside it with the cases `blokctl test` runs without network (blank fields, a
signature computed for a known body, the outage).

## More steps

Media, buttons and lists go only within 24 hours of the person's last message (after that `provider_rejected`: use
`send-template`). An incoming photo, audio or document comes in the webhook as an id: `get-media` downloads it. The tap on
a button or a list row comes in the webhook with the `id` given here.

```json
{ "name": "sendMedia", "node": "whatsapp-cloud/send-media@1", "inputs": { "to": "5511999990000", "type": "document", "url": "https://example.com/a.pdf", "filename": "a.pdf", "caption": "The bill" }, "connect": { "whatsapp": "whatsapp" } }
```

```json
{ "name": "sendInteractive", "node": "whatsapp-cloud/send-interactive@1", "inputs": { "to": "5511999990000", "body": "Confirm?", "buttons": [ { "id": "yes", "title": "Yes" } ], "footer": "Shop" }, "connect": { "whatsapp": "whatsapp" } }
```

```json
{ "name": "sendReaction", "node": "whatsapp-cloud/send-reaction@1", "inputs": { "to": "5511999990000", "messageId": "wamid.0", "emoji": "👍" }, "connect": { "whatsapp": "whatsapp" } }
```

```json
{ "name": "sendLocation", "node": "whatsapp-cloud/send-location@1", "inputs": { "to": "5511999990000", "latitude": -23.55, "longitude": -46.63, "name": "Shop" }, "connect": { "whatsapp": "whatsapp" } }
```

```json
{ "name": "uploadMedia", "node": "whatsapp-cloud/upload-media@1", "inputs": { "contentBase64": "aGk=", "mimeType": "text/plain", "filename": "a.txt" }, "connect": { "whatsapp": "whatsapp" } }
```

```json
{ "name": "getMedia", "node": "whatsapp-cloud/get-media@1", "inputs": { "mediaId": "m1" }, "connect": { "whatsapp": "whatsapp" } }
```

## More steps

A webhook needs two routes at one address: `GET` runs `confirm-webhook` with `{"query": "${request.query}"}` and answers its output, and
`POST` runs `verify-webhook`.

Connection fields added in this version:

- `verifyToken`: Optional. The words you typed as the webhook's verify token (secret), for confirm-webhook.

```json
{ "name": "confirmWebhook", "node": "whatsapp-cloud/confirm-webhook@1", "inputs": { "query": "${request.query}" }, "connect": { "whatsapp": "whatsapp" } }
```

```json
{ "name": "hook", "node": "whatsapp-cloud/read-webhook@1", "inputs": { "body": "${request.rawBody}", "signature": "${request.headers.x-hub-signature-256}" }, "connect": { "whatsapp": "whatsapp" } }
```

`read-webhook` is what most apps want in the `POST` route: queue one job per item of `${hook.messages}` with the message's `id` as
the job's. The recipe `whatsapp-assistant` does it.

## Changelog

- 0.5.0: `whatsapp-cloud/read-webhook@1`.
- 0.4.0: `whatsapp-cloud/confirm-webhook@1`: the GET Meta makes before it uses a webhook's address.
- 0.3.0: `whatsapp-cloud/send-media@1`, `whatsapp-cloud/send-interactive@1`, `whatsapp-cloud/send-reaction@1`, `whatsapp-cloud/send-location@1`, `whatsapp-cloud/upload-media@1` and `whatsapp-cloud/get-media@1`.
- 0.2.0: catalog standard v1. Errors are the common codes: `whatsapp_refused` became `invalid_input`/`unauthorized`/
  `forbidden`/`not_found`/`conflict`/`provider_rejected` by Graph's status and code, `whatsapp_rate_limited` became
  `rate_limited`, `whatsapp_unreachable` became `upstream_unavailable`, `whatsapp_bad_signature` became
  `invalid_signature`, and no answer in time is `timeout`. The three API nodes share `lib/graph.ts` instead of a copy
  each. Blank required fields are refused before any request. `<node>.test.json` files.
- 0.1.0: `whatsapp-cloud/send-text@1`, `whatsapp-cloud/send-template@1`, `whatsapp-cloud/mark-read@1`,
  `whatsapp-cloud/verify-webhook@1`.
