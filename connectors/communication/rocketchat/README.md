# rocketchat

Post messages to Rocket.Chat channels, react to them and list channels.

| Node | What it does | Effects |
|---|---|---|
| `rocketchat/send-message@1` | Posts a message to a channel, a user or a room. `{channel, text, alias?, emoji?, threadId?, attachments?}` → `{status, id?, roomId?}` | `rocketchat.send` |
| `rocketchat/react@1` | Adds a reaction to a message; repeating it changes nothing. `{messageId, emoji}` → `{reacted}` | `rocketchat.react` |
| `rocketchat/list-channels@1` | Lists the public channels, a page at a time. `{limit?, offset?}` → `{channels, total}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Rocket.Chat's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`rocketchat`, provider `rocketchat`:

- `url`: The server's address, e.g. https://chat.example.com.
- `authToken`: A personal access token (secret): Account, Personal Access Tokens.
- `userId`: The user id shown with it.

```bash
blokctl connection add rocketchat --name rocketchat --field url=<url> --field authToken=<authToken> --field userId=<userId>
```

## Writing twice

Rocket.Chat takes no idempotency key. So `send-message` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "sendMessage", "node": "rocketchat/send-message@1", "inputs": { "channel": "#general", "text": "Deployed" }, "connect": { "rocketchat": "rocketchat" } }
```

```json
{ "name": "react", "node": "rocketchat/react@1", "inputs": { "messageId": "m1", "emoji": ":thumbsup:" }, "connect": { "rocketchat": "rocketchat" } }
```

```json
{ "name": "listChannels", "node": "rocketchat/list-channels@1", "inputs": {}, "connect": { "rocketchat": "rocketchat" } }
```

## Use it

`examples/rocketchat-send-message.json` is ejected as `workflows/v1/rocketchat-send-message/rocketchat-send-message.json`: `POST /rocketchat/send-message` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.rocket.chat/apidocs) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.2: a workspace that only reads (`restricted-workspace`) is `forbidden` and a channel that does not exist `not_found`,
  no longer `invalid_input`.
- 0.1.0: first release.
