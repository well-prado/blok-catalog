# matrix

Post messages to Matrix rooms (Element and any other homeserver), read them and join a room.

| Node | What it does | Effects |
|---|---|---|
| `matrix/send-message@1` | Posts a message to a room, once however often the step is retried. `{channel, text, html?, threadId?, notice?}` → `{id, provider}` | `matrix.send` |
| `matrix/list-messages@1` | Reads a room's messages, newest first, a page at a time. `{room, limit?, from?}` → `{messages, next}` | none |
| `matrix/join-room@1` | Joins a room by id or alias; a room the account is in already answers the same. `{room}` → `{roomId}` | `matrix.join` |

Errors are the catalog's common codes (STANDARD.md), the message in Matrix's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`matrix`, provider `matrix`:

- `url`: The homeserver's address, e.g. https://matrix.example.org.
- `accessToken`: The access token of the account that posts (secret).

```bash
blokctl connection add matrix --name matrix --field url=<url> --field accessToken=<accessToken>
```

`send-message` uses the step's key as Matrix's transaction id: a retry of the same step is the same message, never a second one.
End-to-end encrypted rooms are not supported: the message goes in the clear and Matrix clients mark it so.

## Steps

```json
{ "name": "sendMessage", "node": "matrix/send-message@1", "inputs": { "channel": "!r1:example.org", "text": "Deployed", "html": "<b>Deployed</b>", "threadId": "$e0" }, "connect": { "matrix": "matrix" } }
```

```json
{ "name": "listMessages", "node": "matrix/list-messages@1", "inputs": { "room": "!r1:example.org" }, "connect": { "matrix": "matrix" } }
```

```json
{ "name": "joinRoom", "node": "matrix/join-room@1", "inputs": { "room": "#ops:example.org" }, "connect": { "matrix": "matrix" } }
```

## Use it

`examples/matrix-send-message.json` is ejected as `workflows/v1/matrix-send-message/matrix-send-message.json`: `POST /matrix/send-message` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://spec.matrix.org/latest/client-server-api/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
