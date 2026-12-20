# onesignal

Sends push notifications through OneSignal's REST API (`POST /notifications?c=push`).

| Node | Implements | What it does | Errors | Effects |
|---|---|---|---|---|
| `onesignal/send@1` | `push/send@1` | `{tokens[], segments?, title, body, data?, badge?}` → `{status: "sent", sent, failed[{token, reason}], id?}`: one notification to the subscription ids (`include_subscription_ids`, up to 20,000) or, with `tokens: []`, to `segments` (`included_segments`) | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `rate_limited`, `upstream_unavailable`, `timeout` | `onesignal.send` |

`failed[].reason` is `expired` for an id OneSignal lists in `invalid_player_ids` (unsubscribed), and for every id
when it answers "All included players are not subscribed" (then there is no `id`). With segments, `sent` is 0:
OneSignal does not say how many devices a segment reaches. `badge` sets the iOS badge (`ios_badgeType: "SetTo"`).

## Connection

`onesignal`, provider `onesignal`: `appId`, `apiKey` (the App API key, sent as `Authorization: Key ..`) and optional
`apiBase` (default `https://api.onesignal.com`).

```bash
blokctl connection add onesignal --name onesignal --field appId=<app id> --field apiKey=<app api key>
```

## Sending twice

Every request carries `idempotency_key`: a UUID derived from `ctx.stepKey` (a fresh one outside a run). OneSignal
keeps it 30 days and answers a repeated key with the first notification (`Idempotent-Replayed: true`), so a retried or
replayed step never sends twice, and `timeout` is retryable too.

## Use it

`examples/onesignal-notify.json` is ejected as `workflows/v1/onesignal-notify/onesignal-notify.json`: `POST
/push/onesignal` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is `/notifications` on `kit/fake-http.ts`: it checks the `Key` header, the app id and English
content, lists ids starting `gone-` as `invalid_player_ids` (all of them: Message Not Sent), and replays an
idempotency key it has seen; a test scripts 403, 404, 429, 5xx, a dropped connection or a slow answer. Not covered:
`include_aliases`, filters, scheduling and per-language content.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Example step

From `examples/onesignal-notify.json`:

```json
{
  "name": "push",
  "node": "onesignal/send@1",
  "inputs": {
    "tokens": "${request.body.tokens}",
    "title": "${request.body.title}",
    "body": "${request.body.body}"
  },
  "connect": {
    "onesignal": "onesignal"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `onesignal/send@1` (Plane CAT-17).
