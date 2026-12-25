# twilio

Sends SMS and verifies webhooks through Twilio's Programmable Messaging REST API, over plain `fetch`.

| Node | What it does | Effects |
|---|---|---|
| `twilio/send-sms@1` | `POST /2010-04-01/Accounts/<sid>/Messages.json`, Basic auth, form-encoded: `{to, from? \| sender? \| messagingServiceSid?, body? \| text?}` → `{status: "sent", to, sid, twilioStatus, id, provider: "twilio"}`. Implements `sms/send@1` | `twilio.send` |
| `twilio/verify-webhook@1` | Checks `X-Twilio-Signature` for a URL and its POST parameters: `{url, params?, signature}` → `{status: "valid"}`; else `invalid_signature` | none |
| `twilio/send-whatsapp@1` | Sends a WhatsApp message through Twilio: free text in the 24 hours after the person wrote, or an approved template. `{to, from, text?, contentSid?, variables?, mediaUrl?}` → `{status, messageSid?, messageStatus?}` | `twilio.send` |
| `twilio/make-call@1` | Calls a phone and reads a text aloud, or follows the TwiML at a URL. `{to, from, say?, language?, voice?, twimlUrl?, statusCallback?, record?}` → `{status, callSid?, callStatus?}` | `twilio.call` |
| `twilio/list-messages@1` | Lists messages sent and received, the newest first. `{to?, from?, sentAfter?, limit?}` → `{messages}` | none |
| `twilio/lookup-phone@1` | Says whether a phone number is valid and its country, and, for a fee, its line type. `{phone, country?, lineType?}` → `{valid, phone, national, country, lineType, carrier}` | none |
| `twilio/send-code@1` | Sends a login code by SMS, WhatsApp, call or email with Twilio Verify, which makes it and remembers it. `{serviceSid, to, channel?, locale?}` → `{status, verificationSid?}` | `twilio.send` |
| `twilio/check-code@1` | Checks the code a person typed against the one twilio/send-code@1 sent. `{serviceSid, to, code}` → `{approved, reason}` | `twilio.verify` |

`send-sms` answers the catalog's common error codes (`STANDARD.md`), in Twilio's words and code:

- `invalid_input`: neither `body` nor `text`, or no sender (refused before any request); a 400 such as `Invalid 'To'
  Phone Number: ... (Twilio 21211)`.
- `unauthorized`: 401 / 20003, wrong credentials.
- `forbidden`: 403; 21408 (region not enabled), 21608 (a trial account to an unverified number), 20005/20008.
- `not_found`: 404; `conflict`: 409.
- `provider_rejected`: Twilio will not deliver: 21610 (the recipient replied STOP), 21612, 21614, 300xx.
- `rate_limited` (retryable): HTTP 429 / 20429.
- `upstream_unavailable` (retryable): a refused or dropped connection, a 5xx. The message may have gone out.
- `timeout`: no answer in 10 s. The message may have gone out.

It implements `sms/send@1` (`interfaces/sms/send@1.json`): `text` and `sender` are that interface's names for `body`
and `from` (Twilio's own names win when both are given), and `id` is the Message SID (empty when `maybe_sent`). To fit
the interface, `body` is no longer required on its own: a step must give `body` or `text`, which the node checks.

## Example step

```json
{
  "name": "sms",
  "node": "twilio/send-sms@1",
  "inputs": { "to": "${request.body.phone}", "from": "+15557654321", "body": "Your code is ${code.value}" },
  "connect": { "twilio": "twilio" }
}
```

```json
{
  "name": "verify",
  "node": "twilio/verify-webhook@1",
  "inputs": {
    "url": "https://app.example.com/twilio/sms",
    "params": "${request.body}",
    "signature": "${request.headers.x-twilio-signature}"
  },
  "connect": { "twilio": "twilio" }
}
```

`sent` means Twilio accepted it (`twilioStatus` `queued`, or `accepted` through a Messaging Service). Delivery arrives
later on the status callback, with the same `sid`.

## Connection

`twilio`, provider `twilio`:

- `accountSid`: the Account SID (`AC...`).
- `authToken`: the account's auth token. It goes only in the `Authorization` header and never appears in an error.
- `apiBase` (optional): default `https://api.twilio.com`; the tests point it at the fake.

```bash
blokctl connection add twilio --name twilio --field accountSid=<AC...> --field authToken=<token>
```

## Sending twice

Twilio's Messages API takes no idempotency key. So `send-sms` sends only when `ctx.stepStarts` is 1. A step that has
started before (a crash or a timeout after it began) sends nothing and answers `{"status": "maybe_sent", "to"}`: the
workflow decides whether a possible duplicate is worth a second send.

## Verifying webhooks

Twilio signs each webhook with the base64 HMAC-SHA1, keyed by the auth token, of the full URL it called (query string
included) followed by every POST parameter's name and value, sorted by name. In a BLOK workflow the form body is
already parsed, so pass `"params": "${request.body}"` and `"signature": "${request.headers.x-twilio-signature}"`
(checked end to end in `blokctl dev`). `url` must be the URL exactly as configured in Twilio, not what a proxy
forwarded. Not covered: webhooks with a JSON body (Twilio's `bodySHA256` query parameter), and the port variants
Twilio's own libraries also try.

## Use it

`examples/twilio-send-sms.json` is ejected as `workflows/v1/twilio-send-sms/twilio-send-sms.json`: `POST /twilio/sms`
for a signed-in caller, rate limited, every error code given a status. It passes `blokctl check`.

## Fake and tests

`fake/server.ts` is the Messages resource on `kit/fake-http.ts`, answering in Twilio's error shape: wrong credentials
401 #20003, a missing `To` 21604, no sender 21603, no body 21602, Twilio's magic test numbers `+15005550001` (21211)
and `+15005550004` (21610). A test scripts 429, 5xx or a dropped connection. `signWebhook` signs a webhook as Twilio
does, with WebCrypto.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints the apiBase, account sid and auth token to bind
```

Each contract has a `<node>.test.json` beside it with the cases `blokctl test` runs without network (missing fields,
a known HMAC-SHA1 vector, a tampered one, the outage).

## More steps

```json
{ "name": "sendWhatsapp", "node": "twilio/send-whatsapp@1", "inputs": { "to": "+5511999998888", "from": "+14155238886", "contentSid": "HX1", "variables": { "1": "Ana" } }, "connect": { "twilio": "twilio" } }
```

```json
{ "name": "makeCall", "node": "twilio/make-call@1", "inputs": { "to": "+5511999998888", "from": "+15005550006", "say": "Bom dia & boa sorte" }, "connect": { "twilio": "twilio" } }
```

```json
{ "name": "listMessages", "node": "twilio/list-messages@1", "inputs": { "to": "+55" }, "connect": { "twilio": "twilio" } }
```

```json
{ "name": "lookupPhone", "node": "twilio/lookup-phone@1", "inputs": { "phone": "+5511999998888", "lineType": true }, "connect": { "twilio": "twilio" } }
```

```json
{ "name": "sendCode", "node": "twilio/send-code@1", "inputs": { "serviceSid": "VA1", "to": "+5511999998888", "locale": "pt-BR" }, "connect": { "twilio": "twilio" } }
```

```json
{ "name": "checkCode", "node": "twilio/check-code@1", "inputs": { "serviceSid": "VA1", "to": "+5511999998888", "code": "123456" }, "connect": { "twilio": "twilio" } }
```

## Changelog

- 0.4.0: `twilio/send-sms@1` signs in with an API key (`apiKeySid`, `apiKeySecret`) when the connection has one (CAT-92).
- 0.3.0: `twilio/send-whatsapp@1`, `twilio/make-call@1`, `twilio/list-messages@1`, `twilio/lookup-phone@1`, `twilio/send-code@1` and `twilio/check-code@1`.
- 0.2.0: catalog standard v1. Errors are the common codes: `twilio_refused` became `invalid_input`/`unauthorized`/
  `forbidden`/`not_found`/`conflict`/`provider_rejected` by Twilio's status and code, `twilio_rate_limited` became
  `rate_limited`, `twilio_unreachable` became `upstream_unavailable`, `twilio_bad_signature` became
  `invalid_signature`, and no answer in time is `timeout`. `send-sms` implements `sms/send@1`: new optional `text`
  and `sender` (aliases of `body` and `from`), `body` no longer required alone (`body` or `text` is), the output adds
  `id` and `provider`; a missing body or sender is refused before any request. `<node>.test.json` files.
- 0.1.0: `twilio/send-sms@1`, `twilio/verify-webhook@1`.
