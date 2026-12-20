# tiktok

Reports sales and leads to TikTok ads from the server through
[Events API 2.0](https://business-api.tiktok.com/portal/docs), so an ad blocker cannot drop them
the way it drops the browser pixel.

| Node | Implements | What it does | Errors | Effects |
|---|---|---|---|---|
| `tiktok/send-event@1` | `conversion/send@1` | `POST /open_api/v1.3/event/track/` (`event_source: web`) with one event: `{event, eventId, valueCents?, currency?, eventTime?, user?, click?, eventSourceUrl?, testEventCode?}` → `{accepted, provider: "tiktok", eventName, requestId}` | `invalid_input`, `unauthorized`, `forbidden`, `rate_limited`, `upstream_unavailable`, `timeout` | `tiktok.conversion` |

## What it sends

- `event`: a common name is mapped onto TikTok's standard event (`purchase` → `CompletePayment`, `lead` →
  `SubmitForm`, `sign_up` → `CompleteRegistration`, `add_to_cart` → `AddToCart`, `begin_checkout` →
  `InitiateCheckout`, `add_payment_info` → `AddPaymentInfo`, `view_item` → `ViewContent`, `search`, `subscribe`,
  `contact`); any other name goes as given.
- `user.email` / `user.phone` / `user.external_id` are SHA-256 hex. Give `user.emailHash` / `user.phoneHash` already
  hashed, or `user.email` / `user.phone` in clear and the node normalises and hashes them (email trimmed and
  lowercased; phone as E.164, `+` and digits). `click.ttclid`, `user.ttp` (the `_ttp` cookie), `ip` and `userAgent`
  go in clear.
- `properties.value` is `valueCents / 100` in `currency`; `page.url` is `eventSourceUrl`.
- Optional fields also take `null` (an absent `${request.body.x}`), read as not given.

## Sending twice

`event_id` is `eventId`: TikTok dedupes events sharing an `event_id` (and the pixel's when it sends the same id).
So the node sends on every attempt, and `timeout` is retryable: a replayed step can only repeat the same event.

## Errors

TikTok answers HTTP 200 with a `code`; anything but `0` is an error: 40100 or HTTP 429 → `rate_limited`; 401xx (a
missing, wrong or expired token) or HTTP 401 → `unauthorized`; 40001 or HTTP 403 → `forbidden`; 5xxxx or HTTP 5xx, a
dropped connection, nothing listening → `upstream_unavailable`; no answer in `timeoutMs` → `timeout`; any other code
(40002: a bad parameter or unknown pixel) → `invalid_input`, in TikTok's words. A missing `pixelCode` or
`accessToken` is `unauthorized` before any request. The code mapping follows TikTok's Business API return-code
ranges; the docs portal could not be read page by page during this work, so check a new code against it when one
shows up.

## Connection

`tiktok`, provider `tiktok`: `pixelCode`, `accessToken` (secret), optional `testEventCode`, `timeoutMs`, `apiBase`
(default `https://business-api.tiktok.com`).

```bash
blokctl connection add tiktok --name tiktok --field pixelCode=<pixel code> --field accessToken=<token>
```

## Use it

`examples/tiktok-conversion.json` is ejected as `workflows/v1/tiktok-conversion/tiktok-conversion.json`: `POST
/conversions/tiktok` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` answers like the Business API (HTTP 200, `{code, message, request_id, data}`): no token 40104, a
wrong token 40105, an unknown pixel or a non-hex hash 40002; pixel `CSLOW` answers after 1 s. A test scripts 40001,
40100, 50000, HTTP 429/5xx and dropped connections. The fake does not check TikTok's event-time window or match
rules.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, pixel code and token
```

## Example step

From `examples/tiktok-conversion.json`:

```json
{
  "name": "tiktok",
  "node": "tiktok/send-event@1",
  "inputs": {
    "event": "purchase",
    "eventId": "${request.body.orderId}",
    "valueCents": "${request.body.valueCents}",
    "currency": "${request.body.currency}",
    "eventSourceUrl": "${request.body.pageUrl}",
    "user": {
      "email": "${request.body.email}",
      "ip": "${request.ip}",
      "userAgent": "${request.headers.user-agent}",
      "externalId": "${auth.subject}"
    },
    "click": {
      "ttclid": "${request.body.ttclid}"
    }
  },
  "connect": {
    "tiktok": "tiktok"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `tiktok/send-event@1` (Plane CAT-18).
