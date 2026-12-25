# pusher-beams

Publish push notifications through Pusher Beams to the devices of an interest or of your users.

| Node | What it does | Effects |
|---|---|---|
| `pusher-beams/publish@1` | Publishes a notification to every device subscribed to one of the interests, or to every device of the users: give one of the two, and what to send in web, fcm or apns. `{interests?, users?, title?, body?, web?, fcm?, apns?, webhookUrl?}` → `{status, publishId?}` | `push.send` |

Errors are the catalog's common codes (STANDARD.md), the message in Pusher Beams's words: `invalid_input` (400, 422),
`unauthorized` (401), `quota_exceeded` (402: the plan's limit), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`pusher-beams`, provider `pusher-beams`:

- `instanceId`: The Beams instance's id.
- `secretKey`: The instance's secret key (secret).
- `apiBase`: Optional. Default https://<instanceId>.pushnotifications.pusher.com; the tests point it at the fake.

```bash
blokctl connection add pusher-beams --name pusher-beams --field instanceId=<instanceId> --field secretKey=<secretKey>
```

## Writing twice

Pusher Beams takes no idempotency key. So `publish` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `maybe_sent` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{"name": "publish", "node": "pusher-beams/publish@1", "inputs": {"users": ["user-1"], "title": "Hello", "body": "Your order shipped"}, "connect": {"pusher-beams": "pusher-beams"}}
```

## Use it

`examples/pusher-beams-publish.json` is ejected as `workflows/v1/pusher-beams-publish/pusher-beams-publish.json`: `POST /pusher-beams/publish` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://pusher.com/docs/beams/reference/publish-api) shows them; a test scripts each
refusal, a 5xx and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release (Plane CAT-95).
