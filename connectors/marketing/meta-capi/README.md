# meta-capi

Reports sales and leads to Meta (Facebook and Instagram ads) from the server through the
[Conversions API](https://developers.facebook.com/docs/marketing-api/conversions-api), so an ad blocker cannot drop
them the way it drops the browser pixel (often 20-40% of events).

| Node | Implements | What it does | Errors | Effects |
|---|---|---|---|---|
| `meta-capi/send-event@1` | `conversion/send@1` | `POST /<version>/<pixelId>/events` with one event: `{event, eventId, valueCents?, currency?, eventTime?, user?, click?, eventSourceUrl?, actionSource?, testEventCode?}` → `{accepted, provider: "meta", eventName, eventsReceived, fbtraceId}` | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `rate_limited`, `upstream_unavailable`, `timeout` | `meta.conversion` |

## What it sends

- `event`: a common name is mapped onto Meta's standard event (`purchase` → `Purchase`, `lead` → `Lead`, `sign_up` →
  `CompleteRegistration`, `add_to_cart` → `AddToCart`, `begin_checkout` → `InitiateCheckout`, `add_payment_info` →
  `AddPaymentInfo`, `view_item` → `ViewContent`, `search`, `subscribe`, `contact`); any other name goes as given.
- `user_data`: `em` and `ph` are SHA-256 hex. Give `user.emailHash` / `user.phoneHash` already hashed, or `user.email` /
  `user.phone` in clear and the node normalises and hashes them (email trimmed and lowercased; phone digits only, with
  country code, no `+` and no leading zeros: Meta's normal form, which differs from Google's and TikTok's `+E.164`).
  `externalId` is hashed too; `ip` and `userAgent` go in clear as Meta asks.
- `fbc` is `fb.1.<event time in ms>.<fbclid>`; a `click.fbc` cookie value wins. `click.fbp` goes as given.
- `custom_data.value` is `valueCents / 100` in `currency`. `action_source` defaults to `website`.
- Optional fields also take `null` (an absent `${request.body.x}`), read as not given.

## Sending twice

`event_id` is `eventId`. Meta counts an `event_name` + `event_id` pair once within 48 hours, also against the browser
pixel when the pixel sends the same id as `eventID`. So the node sends on every attempt, and `timeout` is retryable:
a replayed step can only produce the same event again, which Meta drops.

## Errors

Graph API error codes ([error handling](https://developers.facebook.com/docs/graph-api/guides/error-handling)) onto
the common codes: 190/102 or HTTP 401 → `unauthorized`; 10, 200-299 or HTTP 403 → `forbidden`; 100 with subcode 33
(no such pixel) or HTTP 404 → `not_found`; 4, 17, 32, 613, 80004 or HTTP 429 → `rate_limited`; 1, 2, `is_transient`
or HTTP 5xx, a dropped connection, nothing listening → `upstream_unavailable`; no answer in `timeoutMs` → `timeout`;
any other refusal (code 100: a bad parameter, an event too old) → `invalid_input`, in Meta's words. A missing
`pixelId` or `accessToken` is `unauthorized` before any request. The token is sent in the body and scrubbed from any
message.

## Connection

`metaCapi`, provider `meta-capi`: `pixelId`, `accessToken` (secret), optional `apiVersion` (default `v26.0`),
`testEventCode`, `timeoutMs`, `apiBase` (default `https://graph.facebook.com`).

```bash
blokctl connection add meta-capi --name metaCapi --field pixelId=<dataset id> --field accessToken=<token>
```

## Use it

`examples/meta-conversion.json` is ejected as `workflows/v1/meta-conversion/meta-conversion.json`: `POST
/conversions/meta` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` answers like the Graph API: `{events_received, messages, fbtrace_id}`; a wrong token answers code
190, an unknown pixel code 100/33, a missing field or a non-hex hash code 100; pixel `777` answers after 1 s. A test
scripts throttling, permission errors, 5xx and dropped connections. The fake does not check Meta's match-quality
rules or the 7-day `event_time` window (the real API answers those as code 100, `invalid_input`).

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, pixel id and token
```

## Example step

From `examples/meta-conversion.json`:

```json
{
  "name": "meta",
  "node": "meta-capi/send-event@1",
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
      "fbclid": "${request.body.fbclid}"
    }
  },
  "connect": {
    "metaCapi": "metaCapi"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `meta-capi/send-event@1` (Plane CAT-18).
