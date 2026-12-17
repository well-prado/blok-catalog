# whatsapp-cloud

Sends WhatsApp messages, marks them read and verifies webhooks through Meta's WhatsApp Business Cloud API (Graph
API `POST /<phoneNumberId>/messages`), over plain `fetch`.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `whatsapp-cloud/send-text@1` | A text message: `{to, body, previewUrl?}` → `{status: "sent", to, waId, messageId}`. Reaches only someone who wrote in the last 24 hours | `whatsapp_refused`, `whatsapp_rate_limited`, `whatsapp_unreachable` | `whatsapp.send` |
| `whatsapp-cloud/send-template@1` | An approved template: `{to, name, language, components?}` → `{status: "sent", to, waId, messageId}`. The only way to open a conversation | same | `whatsapp.send` |
| `whatsapp-cloud/mark-read@1` | Marks an incoming message read: `{messageId}` → `{status: "read", messageId}` | same | `whatsapp.read` |
| `whatsapp-cloud/verify-webhook@1` | Checks `X-Hub-Signature-256` against the raw body: `{body, signature}` → `{status: "valid"}` | `whatsapp_bad_signature` | none |

- `whatsapp_refused`: a 4xx in Meta's words (`(#131030) Recipient phone number not in allowed list: ...`, `(#132001)
  Template name does not exist in the translation`, a bad token, an unknown phone number id).
- `whatsapp_rate_limited`: HTTP 429, or one of Meta's throttling codes (4, 80007, 130429, 131048, 131056), which
  mostly arrive as HTTP 400.
- `whatsapp_unreachable`: no answer, a dropped connection, a 5xx. For a send, the message may have gone out.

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
