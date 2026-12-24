# gotify

Send notifications to your own Gotify server.

| Node | What it does | Effects |
|---|---|---|
| `gotify/send-notification@1` | Sends a notification to whoever follows the application. `{message, title?, priority?, markdown?, openUrl?}` → `{status, id?}` | `gotify.send` |

Errors are the catalog's common codes (STANDARD.md), the message in Gotify's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`gotify`, provider `gotify`:

- `url`: The server's address.
- `appToken`: The application's token (secret).

```bash
blokctl connection add gotify --name gotify --field url=<url> --field appToken=<appToken>
```

## Writing twice

Gotify takes no idempotency key. So `send-notification` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "sendNotification", "node": "gotify/send-notification@1", "inputs": { "message": "**Done**", "title": "Backup", "priority": 5, "markdown": true }, "connect": { "gotify": "gotify" } }
```

## Use it

`examples/gotify-send-notification.json` is ejected as `workflows/v1/gotify-send-notification/gotify-send-notification.json`: `POST /gotify/send-notification` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://gotify.net/api-docs) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
