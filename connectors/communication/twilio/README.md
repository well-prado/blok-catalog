# twilio

Sends SMS and verifies webhooks through Twilio's Programmable Messaging REST API, over plain `fetch`.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `twilio/send-sms@1` | `POST /2010-04-01/Accounts/<sid>/Messages.json`, Basic auth, form-encoded: `{to, from? \| messagingServiceSid?, body}` → `{status: "sent", to, sid, twilioStatus}` | `twilio_refused`, `twilio_rate_limited`, `twilio_unreachable` | `twilio.send` |
| `twilio/verify-webhook@1` | Checks `X-Twilio-Signature` for a URL and its POST parameters: `{url, params?, signature}` → `{status: "valid"}` | `twilio_bad_signature` | none |

- `twilio_refused`: a 4xx in Twilio's words and code (`Invalid 'To' Phone Number: ... (Twilio 21211)`, 21603 for
  neither `from` nor `messagingServiceSid`, 21610 for a recipient who replied STOP, 20003 for wrong credentials).
- `twilio_rate_limited`: HTTP 429 (Twilio 20429).
- `twilio_unreachable`: no answer, a dropped connection, a 5xx. The message may have gone out.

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
