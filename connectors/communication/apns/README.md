# apns

Sends push notifications to iPhone, iPad and Mac apps through Apple Push Notification service: the HTTP/2 provider
API with token-based (.p8) authentication, no packages (`node:http2` and `node:crypto`, in Node and Bun).

| Node | Implements | What it does | Errors | Effects |
|---|---|---|---|---|
| `apns/send@1` | `push/send@1` | `{tokens[], title?, body?, data?, badge?, aps?, payload?, pushType?, topic?, priority?, expiration?, collapseId?}` → `{status: "sent" \| "maybe_sent", sent, failed[{token, reason, detail}]}`: one request per device token over one HTTP/2 connection (20 at a time) | `invalid_input`, `unauthorized`, `forbidden`, `rate_limited`, `upstream_unavailable`, `timeout` | `apns.send` |

`failed[].reason` is `expired` (410 Unregistered: delete the token), `invalid_token` (BadDeviceToken,
DeviceTokenNotForTopic, or not hex: often a sandbox token sent to production), or the error code that stopped that
token (`upstream_unavailable` after others went out, ...). The node throws only when nothing was sent and no failure
was the token's own (a bad key, a 429, APNs down). `failed[].detail` is Apple's own word (`BadDeviceToken`), and an
error has it in its details: a step's `onError` or `catch` reads `${error.details.reason}` and `${error.details.status}`.

`aps` adds Apple's own keys over `title`, `body` and `badge` (`sound`, `category`, `thread-id`, `mutable-content`,
`alert.subtitle`), `payload` custom keys of any JSON shape beside it, and `priority`, `expiration`, `collapseId`,
`pushType` and `topic` are the `apns-*` headers. A background push is `"aps": { "content-available": 1 }` with no
title and no body: it goes without sound, at priority 5. An alert plays the default sound unless `aps` names another;
`"aps": { "sound": null }` plays none.

## Connection

`apns`, provider `apns`: `teamId`, `keyId`, `privateKey` (the .p8 file's contents, PEM or just its base64 body),
`bundleId` (sent as `apns-topic`), `environment` (`production`, the default, or `sandbox` for development builds) and
optional `apiBase`.

```bash
blokctl connection add apns --name apns --field teamId=<team> --field keyId=<key id> \
  --field privateKey="$(cat AuthKey_<key id>.p8)" --field bundleId=com.example.app --field environment=production
```

The provider token (an ES256 JWT) is signed once per key and reused for 50 minutes, as Apple asks (no new one more
often than every 20 minutes, none older than 60); a 403 `InvalidProviderToken`/`ExpiredProviderToken` drops it.

## Sending twice

APNs takes no idempotency key. The node sends only when `ctx.stepStarts` is 1; a step that has started before sends
nothing and answers `{"status": "maybe_sent", "sent": 0, "failed": []}`. Each notification also carries an `apns-id`
derived from the step key and the token, and, unless the step gives `collapseId`, an `apns-collapse-id` derived from the step key, so a duplicate that
does reach a device replaces the first one on screen. `upstream_unavailable` and `timeout` say a notification may
have been sent.

## Use it

`examples/apns-notify.json` is ejected as `workflows/v1/apns-notify/apns-notify.json`: `POST /push/apns` for a
signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is a cleartext HTTP/2 (`node:http2`) APNs, not `kit/fake-http.ts` (HTTP/1): it verifies the ES256
provider token against the test key's public half (kid, iss, iat), checks `apns-topic`, answers 410 `Unregistered` and
400 `BadDeviceToken` for two fixed tokens, and lets a test script a status, a dropped stream or no answer. Not covered:
TLS and ALPN against Apple's hosts (the real client uses `https://` and `node:http2`'s default TLS).

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and a throwaway key
```

## Example step

From `examples/apns-notify.json`:

```json
{
  "name": "push",
  "node": "apns/send@1",
  "inputs": {
    "tokens": "${request.body.tokens}",
    "title": "${request.body.title}",
    "body": "${request.body.body}"
  },
  "connect": {
    "apns": "apns"
  }
}
```

## Changelog

- 0.2.0 (2026-12-25): `aps`, `payload`, `pushType`, `topic`, `priority`, `expiration` and `collapseId`; `title` and
  `body` are optional, for a background push (Plane CAT-94).
- 0.1.0 (2026-12-20): first version, with `apns/send@1` (Plane CAT-17).
