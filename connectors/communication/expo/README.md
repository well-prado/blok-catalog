# expo

Sends push notifications to Expo / React Native apps through the Expo push API (`exp.host/--/api/v2/push/send`).

| Node | Implements | What it does | Errors | Effects |
|---|---|---|---|---|
| `expo/send@1` | `push/send@1` | `{tokens[], title, body, data?, badge?, ttlSeconds?, urgency?, topic?, channelId?}` → `{status: "sent" \| "maybe_sent", sent, failed[{token, reason}], tickets?[{token, id}]}`: batches of 100 messages, one after another | `invalid_input`, `unauthorized`, `forbidden`, `rate_limited`, `upstream_unavailable`, `timeout` | `expo.send` |

`failed[].reason` is `expired` (ticket error `DeviceNotRegistered`: delete the token), `invalid_token` (not
`ExponentPushToken[..]`/`ExpoPushToken[..]`, never sent), Expo's ticket error as is (`MessageTooBig`,
`MessageRateExceeded`, `MismatchSenderId`, `InvalidCredentials`), or the error code that stopped the token's batch
after another batch went out. The node throws only when nothing was sent and no failure was the token's own.

An ok ticket means Expo took the message, not that the device got it: `tickets` gives each ticket id, for Expo's
`getReceipts` later (where a late `DeviceNotRegistered` also shows up).

`ttlSeconds` is how long it is worth to a phone that is off, `urgency: "high"` wakes a sleeping Android, `topic` makes a
later one take the place of an earlier one, and `channelId` is the Android channel, which the app must have made.

## Connection

The connection is optional: Expo asks for no key until the project turns on enhanced push security.

`expo`, provider `expo`: `accessToken` (optional; needed when the Expo project turns on enhanced push security) and
optional `apiBase` (default `https://exp.host`).

```bash
blokctl connection add expo --name expo --field accessToken=<expo access token>
```

## Sending twice

Expo takes no idempotency key. The node sends only when `ctx.stepStarts` is 1; a step that has started before sends
nothing and answers `{"status": "maybe_sent", "sent": 0, "failed": []}`. `upstream_unavailable` and `timeout` say a
notification may have been sent.

## Use it

`examples/expo-notify.json` is ejected as `workflows/v1/expo-notify/expo-notify.json`: `POST /push/expo` for a
signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is the push/send endpoint on `kit/fake-http.ts`: ok tickets in order, `DeviceNotRegistered` and
`MessageTooBig` for two fixed tokens, 401 for a wrong access token, 400 past 100 messages; a test scripts 4xx, 429, 5xx,
a dropped connection or a slow answer. Not covered: receipts (`getReceipts`) and gzip request bodies.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Example step

From `examples/expo-notify.json`:

```json
{
  "name": "push",
  "node": "expo/send@1",
  "inputs": {
    "tokens": "${request.body.tokens}",
    "title": "${request.body.title}",
    "body": "${request.body.body}"
  },
  "connect": {
    "expo": "expo"
  }
}
```

## Changelog

- 0.2.0 (2026-12-28): `ttlSeconds`, `urgency`, `topic` and `channelId`; the connection is optional (CAT-122).
- 0.1.0 (2026-12-20): first version, with `expo/send@1` (Plane CAT-17).
