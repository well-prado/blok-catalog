# getstream

Send messages to a GetStream (Stream Chat) channel from the server.

| Node | What it does | Effects |
|---|---|---|
| `getstream/send-message@1` | Sends a message to a channel as one of the app's users. The message's id comes from the step's own key, so a maybe_sent answer still says which message to look for. `{channelType?, channelId, userId, text, parentId?, attachments?, silent?, skipPush?, custom?}` → `{status, id}` | `chat.send` |

The user in `userId` and the channel must exist: these nodes create neither.

Errors are the catalog's common codes (STANDARD.md), the message in Stream Chat's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`getstream`, provider `getstream`:

- `apiKey`: The app's API key.
- `apiSecret`: The app's API secret (secret): the nodes sign a server token with it.
- `apiBase`: Optional. Default https://chat.stream-io-api.com; the tests point it at the fake.

```bash
blokctl connection add getstream --name getstream --field apiKey=<apiKey> --field apiSecret=<apiSecret>
```

## Writing twice

Stream does not document what a second message with the same id does. So `send-message` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `maybe_sent` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{"name": "sendMessage", "node": "getstream/send-message@1", "inputs": {"channelId": "order-42", "userId": "support", "text": "Your order shipped"}, "connect": {"getstream": "getstream"}}
```

## Use it

`examples/getstream-send-message.json` is ejected as `workflows/v1/getstream-send-message/getstream-send-message.json`: `POST /getstream/send-message` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://getstream.io/chat/docs/node/send-message/) shows them; a test scripts each
refusal, a 5xx and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release (Plane CAT-95).
