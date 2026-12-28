# webpush

Sends browser push notifications with the Web Push protocol: the payload encrypted for each subscription with
`aes128gcm` (RFC 8291, RFC 8188) and each request signed with VAPID (RFC 8292, an ES256 JWT). No packages: only
`node:crypto` and `fetch`.

| Node | Implements | What it does | Errors | Effects |
|---|---|---|---|---|
| `webpush/send@1` | `push/send@1` | `{tokens[], title, body, data?, badge?, ttlSeconds?, urgency?, topic?}` → `{status: "sent" \| "maybe_sent", sent, failed[{token, reason}]}`: one encrypted POST per subscription (20 at a time) | `invalid_input`, `unauthorized`, `forbidden`, `rate_limited`, `upstream_unavailable`, `timeout` | `webpush.send` |

A token is a PushSubscription as JSON, what `JSON.stringify(subscription)` gives in the browser:
`{"endpoint": "https://..", "keys": {"p256dh": "..", "auth": ".."}}`. The service worker receives
`{title, body, data?, badge?}` as JSON (`event.data.json()`), at most 3993 bytes of it.

`failed[].reason` is `expired` (404/410: the subscription is gone, delete it), `invalid_token` (not JSON, no usable
keys, or an endpoint that is refused: see below), or the error code its push service answered. The node throws only
when nothing was sent and no failure was the token's own.

## The endpoint is user input

The browser writes the endpoint, so a caller who can store a subscription can name any URL. The node reaches only
`https:` endpoints on a host name (never an IP address, `localhost` or a name without a dot) and does not follow
redirects. A host name that resolves to a private address is still reached: put the app's egress behind a proxy if
that matters, or check endpoints against your push services (`fcm.googleapis.com`, `updates.push.services.mozilla.com`,
`web.push.apple.com`, `*.notify.windows.com`) when storing them. The connection field `insecureEndpoints=true` lifts
the rule, for tests against a local fake only.

## Connection

`webpush`, provider `webpush`: `vapidPublicKey` (base64url, the `applicationServerKey` the page subscribed with),
`vapidPrivateKey` (base64url, 32 bytes), `subject` (`mailto:` or `https:`).

```bash
blokctl connection add webpush --name webpush --field vapidPublicKey=<public> --field vapidPrivateKey=<private> \
  --field subject=mailto:ops@example.com
```

`bun fake/server.ts` prints a fresh VAPID key pair (`npx web-push generate-vapid-keys` makes the same format).

## Sending twice

No push service takes an idempotency key. The node sends only when `ctx.stepStarts` is 1; a step that has started
before sends nothing and answers `{"status": "maybe_sent", "sent": 0, "failed": []}`. Each message also carries a
`Topic` derived from the step key, so a duplicate still waiting in the push service (an offline browser) replaces
the first.

## When it arrives late

A phone may be off for hours. Without more, the push service keeps a message 4 weeks and delivers it at normal urgency.
For news that ages, say so: `ttlSeconds` drops it after that long (0: now or never), `urgency: "high"` wakes a phone that
is saving battery, and messages with the same `topic` (an order's id) replace each other while they wait, so the device
gets only the last one.

## Use it

`examples/webpush-notify.json` is ejected as `workflows/v1/webpush-notify/webpush-notify.json`: `POST /push/web` for
a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is a push service on its own `Bun.serve` (not `kit/fake-http.ts`, which decodes bodies as text and
would lose the encrypted bytes): it verifies the VAPID JWT (signature, `aud` = its origin, `exp` within 24 h, `sub`) and
`k`, needs `TTL` and `Content-Encoding: aes128gcm`, answers 201, 410 at `/push/gone`, 404 at `/push/missing`, 413 past
4096 bytes, and lets a test script a status or a dropped connection. The tests decrypt what reached it with each
subscription's private key, with their own RFC 8291 reader (`hkdfSync`), apart from the handler's code.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and a VAPID key pair
```

## Example step

From `examples/webpush-notify.json`:

```json
{
  "name": "push",
  "node": "webpush/send@1",
  "inputs": {
    "tokens": "${request.body.tokens}",
    "title": "${request.body.title}",
    "body": "${request.body.body}"
  },
  "connect": {
    "webpush": "webpush"
  }
}
```

## Changelog

- 0.2.0 (2026-12-28): `webpush/send@1` takes `ttlSeconds`, `urgency` and `topic`; without them it sends as before.
- 0.1.0 (2026-12-20): first version, with `webpush/send@1` (Plane CAT-17).
