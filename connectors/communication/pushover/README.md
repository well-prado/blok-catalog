# pushover

Send Pushover notifications to a person's or a group's phones, and see whether an emergency one was acknowledged.

| Node | What it does | Effects |
|---|---|---|
| `pushover/send-message@1` | Sends a notification. An emergency one repeats until someone acknowledges it. `{message, title?, priority?, url?, urlTitle?, sound?, device?, html?, ttlSeconds?, retrySeconds?, expireSeconds?}` → `{status, requestId?, receipt?}` | `push.send` |
| `pushover/get-receipt@1` | Says whether an emergency notification was acknowledged. Ask at most every 5 seconds. `{receipt}` → `{acknowledged, acknowledgedAt, acknowledgedBy, expired}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Pushover's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. A 429 is `quota_exceeded` here: the application's messages of the month are spent. A wrong token or user key is `unauthorized`.

## Connection

`pushover`, provider `pushover`:

- `token`: The application's API token (secret).
- `user`: The user's or the group's key (secret).
- `apiBase`: Optional. Default https://api.pushover.net; the tests point it at the fake.

```bash
blokctl connection add pushover --name pushover --field token=<token> --field user=<user>
```

## Writing twice

Pushover takes no idempotency key. So `send-message` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "sendMessage", "node": "pushover/send-message@1", "inputs": { "message": "Disk is full", "priority": 2 }, "connect": { "pushover": "pushover" } }
```

```json
{ "name": "getReceipt", "node": "pushover/get-receipt@1", "inputs": { "receipt": "rc1" }, "connect": { "pushover": "pushover" } }
```

## Use it

`examples/pushover-send-message.json` is ejected as `workflows/v1/pushover-send-message/pushover-send-message.json`: `POST /pushover/send-message` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://pushover.net/api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
