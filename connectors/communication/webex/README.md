# webex

Send messages to a Webex space or person, with Markdown and Adaptive Cards.

| Node | What it does | Effects |
|---|---|---|
| `webex/send-message@1` | Sends a message to a space, or to a person by id or e-mail: give exactly one of the three. `{roomId?, toPersonId?, toPersonEmail?, text?, markdown?, parentId?, fileUrl?, card?}` → `{status, id?, roomId?}` | `chat.send` |

Errors are the catalog's common codes (STANDARD.md), the message in Webex's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`webex`, provider `webex`:

- `token`: A bot's access token, or a person's or an integration's (secret).
- `apiBase`: Optional. Default https://webexapis.com; the tests point it at the fake.

```bash
blokctl connection add webex --name webex --field token=<token>
```

## Writing twice

Webex takes no idempotency key. So `send-message` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `maybe_sent` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{"name": "sendMessage", "node": "webex/send-message@1", "inputs": {"toPersonEmail": "ana@example.com", "markdown": "**Disk is full**"}, "connect": {"webex": "webex"}}
```

## Use it

`examples/webex-send-message.json` is ejected as `workflows/v1/webex-send-message/webex-send-message.json`: `POST /webex/send-message` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.webex.com/docs/api/v1/messages) shows them; a test scripts each
refusal, a 5xx and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release (Plane CAT-95).
