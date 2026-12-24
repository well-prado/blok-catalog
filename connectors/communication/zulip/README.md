# zulip

Send messages to Zulip channels and people, and read a topic.

| Node | What it does | Effects |
|---|---|---|
| `zulip/send-message@1` | Sends a message to a channel's topic, or to people. `{content, channel?, topic?, users?}` → `{status, id?}` | `zulip.send` |
| `zulip/list-messages@1` | Reads the last messages of a channel or of one topic, the oldest first. `{channel, topic?, limit?, before?}` → `{messages}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Zulip's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`zulip`, provider `zulip`:

- `url`: The organization's address, e.g. https://acme.zulipchat.com.
- `email`: The bot's e-mail address.
- `apiKey`: Its API key (secret).

```bash
blokctl connection add zulip --name zulip --field url=<url> --field email=<email> --field apiKey=<apiKey>
```

## Writing twice

Zulip takes no idempotency key. So `send-message` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "sendMessage", "node": "zulip/send-message@1", "inputs": { "channel": "ops", "topic": "deploys", "content": "Done" }, "connect": { "zulip": "zulip" } }
```

```json
{ "name": "listMessages", "node": "zulip/list-messages@1", "inputs": { "channel": "ops", "topic": "deploys", "limit": 1 }, "connect": { "zulip": "zulip" } }
```

## Use it

`examples/zulip-send-message.json` is ejected as `workflows/v1/zulip-send-message/zulip-send-message.json`: `POST /zulip/send-message` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://zulip.com/api/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.2.0: `users` takes ids too; a channel that does not exist is `not_found`, not `invalid_input`.
- 0.1.0: first release.
