# pushpad

Send web push notifications through Pushpad to everyone who subscribed, to some users or to a segment.

| Node | What it does | Effects |
|---|---|---|
| `pushpad/send-notification@1` | Sends a web push notification now or at a time, to every subscriber, or only to the uids and tags given. `{body, title?, targetUrl?, iconUrl?, badgeUrl?, imageUrl?, ttlSeconds?, requireInteraction?, silent?, urgent?, starred?, customData?, actions?, sendAt?, uids?, tags?, customMetrics?}` → `{status, id?, scheduled?, uids?}` | `push.send` |

Errors are the catalog's common codes (STANDARD.md), the message in Pushpad's words: `invalid_input` (400, 422),
`unauthorized` (401), `quota_exceeded` (402: the plan's limit), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`pushpad`, provider `pushpad`:

- `accessToken`: An access token from the account's settings (secret).
- `projectId`: The project's id.
- `apiBase`: Optional. Default https://pushpad.xyz; the tests point it at the fake.

```bash
blokctl connection add pushpad --name pushpad --field accessToken=<accessToken> --field projectId=<projectId>
```

## Writing twice

Pushpad takes no idempotency key. So `send-notification` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `maybe_sent` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{"name": "sendNotification", "node": "pushpad/send-notification@1", "inputs": {"body": "Your order shipped", "targetUrl": "https://example.com/orders/42", "uids": ["user-1"]}, "connect": {"pushpad": "pushpad"}}
```

## Use it

`examples/pushpad-send-notification.json` is ejected as `workflows/v1/pushpad-send-notification/pushpad-send-notification.json`: `POST /pushpad/send-notification` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://pushpad.xyz/docs/rest_api) shows them; a test scripts each
refusal, a 5xx and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release (Plane CAT-95).
