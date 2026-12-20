# ga4

Sends sales and other events to Google Analytics 4 from the server through the
[Measurement Protocol](https://developers.google.com/analytics/devguides/collection/protocol/ga4/reference), so an
ad blocker cannot drop them the way it drops gtag.

| Node | Implements | What it does | Errors | Effects |
|---|---|---|---|---|
| `ga4/send-event@1` | `conversion/send@1` | `POST /mp/collect?measurement_id=..&api_secret=..` with one event: `{event, eventId, valueCents?, currency?, eventTime?, user?, click?, clientId?, userId?, validate?}` → `{accepted, provider: "ga4", status: sent \| validated \| maybe_sent, eventName, validationMessages?}` | `invalid_input`, `unauthorized`, `rate_limited`, `upstream_unavailable`, `timeout` | `ga4.event` |

## Read this first: 2xx means received, not valid

The Measurement Protocol answers 2xx to everything it receives: a malformed event, an unknown measurement id and a
wrong `api_secret` included. It never says an event was dropped. So `accepted: true` with `status: "sent"` means
only that Google received it. To check an event, send it once with `validate: true`: the node posts it to
`/debug/mp/collect` (with `validation_behavior: ENFORCE_RECOMMENDATIONS`), which records nothing, and answers
`status: "validated"`, `accepted` true when GA4 found nothing wrong, and GA4's `validationMessages`
(`fieldPath`, `description`, `validationCode`). The debug endpoint does not check the `api_secret` either: watch
the event arrive in GA4's Realtime report once.

## What it sends

- `events[0].name`: `lead` → `generate_lead`; `purchase`, `sign_up`, `add_to_cart`, `begin_checkout`,
  `add_payment_info`, `view_item` and `search` already are GA4 names; any other name goes as given, and one GA4 would
  drop (not `^[A-Za-z][A-Za-z0-9_]{0,39}$`, or `ga_`/`google_`/`firebase_`/`_` prefix) is `invalid_input` first.
- `params`: `transaction_id` = `eventId`, `value` = `valueCents / 100`, `currency`.
- `client_id` = `clientId`, the browser's GA client id (the `_ga` cookie without its `GA1.1.` prefix, e.g.
  `123.456`): it ties the event to the visit and its source. Without it the node derives a stable id from `eventId`:
  the event is counted but not attributed to a session.
- `user_id` = `userId`; `timestamp_micros` from `eventTime` (GA4 takes up to 72 hours back); `ip_override` and
  `user_agent` from `user.ip` and `user.userAgent`.
- `user_data`: `sha256_email_address` / `sha256_phone_number` from `user.emailHash` / `user.phoneHash`, or from
  `user.email` / `user.phone` normalised and hashed here (email lowercased, spaces removed, dots before `@` dropped
  for gmail.com and googlemail.com; phone E.164 with `+`). GA4 uses it only when user-provided data collection is on.
- Click ids are not sent: GA4 attributes through the `client_id`'s visit.
- Optional fields also take `null` (an absent `${request.body.x}`), read as not given.

## Sending twice

GA4 drops a `purchase` (and a `refund`) whose `transaction_id` it has seen, so those are sent on every attempt. Any
other event has no dedupe at GA4: the node sends it only on a step's first start (`ctx.stepStarts` 1, or outside a
run) and a replayed step answers `{accepted: false, status: "maybe_sent"}` without sending.

## Errors

A missing `measurementId` or `apiSecret` is `unauthorized` before any request. HTTP 429 → `rate_limited`; 401/403 →
`unauthorized`; other 4xx → `invalid_input`; 5xx, a dropped connection, nothing listening → `upstream_unavailable`;
no answer in `timeoutMs` → `timeout`. Messages never carry the URL (it holds the `api_secret`).

## Connection

`ga4`, provider `ga4`: `measurementId`, `apiSecret` (secret), optional `timeoutMs`, `apiBase` (default
`https://www.google-analytics.com`; `https://region1.google-analytics.com` to collect in the EU).

```bash
blokctl connection add ga4 --name ga4 --field measurementId=G-XXXXXXX --field apiSecret=<secret>
```

## Use it

`examples/ga4-purchase.json` is ejected as `workflows/v1/ga4-purchase/ga4-purchase.json`: `POST /conversions/ga4`
for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts`: `/mp/collect` answers 204 to anything (as GA4 does); `/debug/mp/collect` answers
`{validationMessages}` for a missing `client_id`, a bad event name or a value without currency (GA4's real validator
checks much more); measurement id `G-SLOW` answers after 1 s. A test scripts 429, 403, 4xx, 5xx and dropped
connections, which the real endpoint seldom sends.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, measurement id and secret
```

## Example step

From `examples/ga4-purchase.json`:

```json
{
  "name": "ga4",
  "node": "ga4/send-event@1",
  "inputs": {
    "event": "purchase",
    "eventId": "${request.body.orderId}",
    "valueCents": "${request.body.valueCents}",
    "currency": "${request.body.currency}",
    "clientId": "${request.body.gaClientId}",
    "userId": "${auth.subject}",
    "user": {
      "email": "${request.body.email}",
      "ip": "${request.ip}",
      "userAgent": "${request.headers.user-agent}"
    }
  },
  "connect": {
    "ga4": "ga4"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `ga4/send-event@1` (Plane CAT-18).
