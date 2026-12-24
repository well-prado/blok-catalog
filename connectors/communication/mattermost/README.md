# mattermost

Post, edit and reply to messages on a Mattermost server through its API v4.

| Node | What it does | Effects |
|---|---|---|
| `mattermost/post-message@1` | Posts a Markdown message to a channel, or as a reply in a thread. `{channelId, text, threadId?, attachments?}` → `{status, id?}` | `mattermost.send` |
| `mattermost/update-message@1` | Rewrites a message. Repeating it writes the same text again. `{messageId, text}` → `{id}` | `mattermost.send` |
| `mattermost/find-channel@1` | Finds a channel's id by its team's and its own name. `{team, channel}` → `{id, displayName}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Mattermost's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`mattermost`, provider `mattermost`:

- `serverUrl`: Your Mattermost server's URL.
- `token`: A bot's or a personal access token (secret).

```bash
blokctl connection add mattermost --name mattermost --field serverUrl=<serverUrl> --field token=<token>
```

## Writing twice

Mattermost takes no idempotency key. So `post-message` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "postMessage", "node": "mattermost/post-message@1", "inputs": { "channelId": "ch1", "text": "Deploy **done**", "threadId": "p0" }, "connect": { "mattermost": "mattermost" } }
```

```json
{ "name": "updateMessage", "node": "mattermost/update-message@1", "inputs": { "messageId": "p1", "text": "Done" }, "connect": { "mattermost": "mattermost" } }
```

```json
{ "name": "findChannel", "node": "mattermost/find-channel@1", "inputs": { "team": "acme", "channel": "deploys" }, "connect": { "mattermost": "mattermost" } }
```

## Use it

`examples/mattermost-post-message.json` is ejected as `workflows/v1/mattermost-post-message/mattermost-post-message.json`: `POST /mattermost/post-message` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.mattermost.com/api-documentation/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
