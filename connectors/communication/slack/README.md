# slack

Posts, updates, deletes and reads Slack messages with a bot through the Web API, finds channels and people, reacts, shares
files, checks the requests Slack sends, or posts through an incoming webhook.

| Node | What it does | Effects |
|---|---|---|
| `slack/send-message@1` | `chat.postMessage`: `{channel, text, blocks?, threadTs?, threadId?}` → `{status: "sent", channel, ts, id, provider: "slack"}`; implements `chat/post@1` | `slack.send` |
| `slack/update-message@1` | `chat.update` of a bot message: `{channel, ts, text, blocks?}` → `{channel, ts}` | `slack.update` |
| `slack/webhook-send@1` | an incoming webhook (the channel is the webhook's): `{text, blocks?}` → `{status: "sent"}` | `slack.send` |
| `slack/list-messages@1` | Lists a channel's messages, newest first, one page at a time. `{channel, oldest?, latest?, limit?, cursor?}` → `{messages, nextCursor}` | none |
| `slack/list-replies@1` | Lists the messages of a thread, the first one included, oldest first. `{channel, threadTs, limit?, cursor?}` → `{messages, nextCursor}` | none |
| `slack/delete-message@1` | Deletes a message the bot posted. `{channel, ts}` → `{deleted}` | `slack.delete` |
| `slack/add-reaction@1` | Adds an emoji reaction to a message. Repeating it leaves one reaction. `{channel, ts, emoji}` → `{added}` | `slack.write` |
| `slack/list-channels@1` | Lists the workspace's channels, one page at a time. `{types?, includeArchived?, limit?, cursor?}` → `{channels, nextCursor}` | none |
| `slack/create-channel@1` | Creates a channel. A name already taken is conflict. `{name, isPrivate?}` → `{status, channelId?, name?}` | `slack.write` |
| `slack/invite-user@1` | Adds a person to a channel. Someone already in it stays, with no error. `{channel, userId}` → `{invited}` | `slack.write` |
| `slack/get-user@1` | Reads a person by id or by email: use their id as the channel of send-message to write to them. `{userId?, email?}` → `{user}` | none |
| `slack/list-users@1` | Lists the workspace's people and bots, one page at a time. `{limit?, cursor?}` → `{users, nextCursor}` | none |
| `slack/upload-file@1` | Shares a file, 10 MB at most, in a channel, with an optional message or inside a thread. `{channel, filename, contentBase64, title?, comment?, threadTs?}` → `{status, fileId?}` | `slack.send` |
| `slack/verify-webhook@1` | Checks that a request comes from Slack (X-Slack-Signature over the raw body, 5 minutes at most) and answers the event, slash command or button click, parsed. `{signature, timestamp, body}` → `{type, event, challenge}` | none |

Every node answers the catalog's common error codes (`STANDARD.md`), picked by Slack's own error word (the Web API
answers most refusals with HTTP 200 and `{"ok": false, "error"}`; a webhook answers the word as text):

| code | Slack says |
|---|---|
| `invalid_input` | `no_text`, `msg_too_long`, `invalid_blocks`, `invalid_payload`, a 400; blank text is refused before any request |
| `unauthorized` | `not_authed`, `invalid_auth`, `token_revoked`, `token_expired`, a webhook's `no_service` |
| `forbidden` | `missing_scope`, `not_in_channel`, `restricted_action`, `action_prohibited`, `cant_update_message` |
| `not_found` | `channel_not_found`, `message_not_found` |
| `conflict` | `is_archived`, `channel_is_archived`, `edit_window_closed` |
| `provider_rejected` | any other refusal, in Slack's words |
| `rate_limited` (retryable) | a 429 (with Slack's `Retry-After` in the message), or `rate_limited` |
| `upstream_unavailable` (retryable) | no answer, a refused or dropped connection, a 5xx, `internal_error`/`fatal_error`/`service_unavailable` |
| `timeout` | no answer in 10 s; retryable only for `update-message`, which is idempotent |

`send-message` implements `chat/post@1` (`interfaces/chat/post@1.json`): `id` is the message's `ts` (empty when
`maybe_sent`) and `threadId` is the interface's name for `threadTs`. `webhook-send` does not: a webhook answers no
message id.

## Example step

```json
{
  "name": "post",
  "node": "slack/send-message@1",
  "inputs": { "channel": "#orders", "text": "New order ${order.id}" },
  "connect": { "slack": "slack" }
}
```

```json
{
  "name": "done",
  "node": "slack/update-message@1",
  "inputs": { "channel": "${post.channel}", "ts": "${post.ts}", "text": "Order ${order.id} shipped" },
  "connect": { "slack": "slack" }
}
```

```json
{ "name": "alert", "node": "slack/webhook-send@1", "inputs": { "text": "Deploy finished" }, "connect": { "slack": "slack" } }
```

## Connection

`slack`, provider `slack`:

- `botToken`: the bot's OAuth token, with the `chat:write` scope. It travels only in the `Authorization` header and
  never appears in an error. Needed by `send-message` and `update-message`.
- `webhookUrl` (optional): an incoming-webhook URL. It is a secret too (whoever holds it can post), and never appears
  in an error. Needed by `webhook-send`.
- `signingSecret` (optional): the app's signing secret (Basic Information). Needed by `verify-webhook`.
- `apiBase` (optional): the Web API base, or the fake. Default `https://slack.com/api`.

```bash
blokctl connection add slack --name slack --field botToken=<xoxb token> --field webhookUrl=<webhook URL>
```

## Sending twice

Slack takes no idempotency key on a post, and a webhook answers no message id to read back. So `send-message` and
`webhook-send` post only when `ctx.stepStarts` is 1. A step that has started before (a crash or a timeout after it
began) posts nothing and answers `{"status": "maybe_sent", …}`: the workflow decides whether a possible duplicate is
worth a second post. `update-message` sets a message to the same content however often it runs, so it runs on every
start.

## Use it

`examples/slack-notify.json` is ejected as `workflows/v1/slack-notify/slack-notify.json`: `POST /slack/notify` for a
signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is `chat.postMessage`, `chat.update` and an incoming webhook on `kit/fake-http.ts`: a missing or
wrong token answers `not_authed`/`invalid_auth`, channel `C0UNKNOWN` answers `channel_not_found`, an update of a ts it
never posted answers `message_not_found`, a wrong webhook path answers 404 `no_service`. `limitNext(seconds)` makes
the next request a 429 with `Retry-After` (kit's scripted answers carry no headers); a test scripts a 5xx, an
`{"ok": false}` or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, token and webhook URL, to bind as apiBase, botToken, webhookUrl
```

Each contract has a `<node>.test.json` beside it with the cases `blokctl test` runs without network.

## More steps

Bot scopes: `channels:history` and `groups:history` to read, `channels:read`, `channels:manage`, `users:read`,
`users:read.email`, `reactions:write`, `files:write`. The bot must be in a channel to read it. Slack gives apps sold
outside its Marketplace one `list-messages` or `list-replies` call a minute, 15 messages each; an app made for your own
workspace keeps the normal limits.

`verify-webhook` is the first step of a route Slack calls (events, slash commands, buttons). When `challenge` is not null,
answer `{ "challenge": "${check.challenge}" }`: that is how Slack confirms the address. Slack sends an event again when
the route takes over 3 seconds: answer first, work in a queue, and key it by the event's `event_id`.

```json
{ "name": "listMessages", "node": "slack/list-messages@1", "inputs": { "channel": "C1", "oldest": "1699999999" }, "connect": { "slack": "slack" } }
```

```json
{ "name": "listReplies", "node": "slack/list-replies@1", "inputs": { "channel": "C1", "threadTs": "1700000000.000100" }, "connect": { "slack": "slack" } }
```

```json
{ "name": "deleteMessage", "node": "slack/delete-message@1", "inputs": { "channel": "C1", "ts": "1700000000.000100" }, "connect": { "slack": "slack" } }
```

```json
{ "name": "addReaction", "node": "slack/add-reaction@1", "inputs": { "channel": "C1", "ts": "1700000000.000100", "emoji": ":eyes:" }, "connect": { "slack": "slack" } }
```

```json
{ "name": "listChannels", "node": "slack/list-channels@1", "inputs": { "types": [ "public_channel", "private_channel" ] }, "connect": { "slack": "slack" } }
```

```json
{ "name": "createChannel", "node": "slack/create-channel@1", "inputs": { "name": "launch-2027" }, "connect": { "slack": "slack" } }
```

```json
{ "name": "inviteUser", "node": "slack/invite-user@1", "inputs": { "channel": "C1", "userId": "U1" }, "connect": { "slack": "slack" } }
```

```json
{ "name": "getUser", "node": "slack/get-user@1", "inputs": { "email": "ada@example.com" }, "connect": { "slack": "slack" } }
```

```json
{ "name": "listUsers", "node": "slack/list-users@1", "inputs": { "limit": 50 }, "connect": { "slack": "slack" } }
```

```json
{ "name": "uploadFile", "node": "slack/upload-file@1", "inputs": { "channel": "C1", "filename": "a.txt", "contentBase64": "aGk=", "comment": "The report" }, "connect": { "slack": "slack" } }
```

```json
{ "name": "verifyWebhook", "node": "slack/verify-webhook@1", "inputs": { "signature": "${request.headers.x-slack-signature}", "timestamp": "${request.headers.x-slack-request-timestamp}", "body": "${request.rawBody}" }, "connect": { "slack": "slack" } }
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add slack --name slack-app --field clientId=... --field clientSecret=...
blokctl connection connect slack --connector slack
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. The scopes are the bot's. Turn on token rotation in the app if you want tokens that end
every 12 hours: BLOK renews them. `signingSecret` and `webhookUrl` stay in an ordinary connection with the account's
name.

## Changelog

- 0.3.1: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.3.0: `slack/list-messages@1`, `slack/list-replies@1`, `slack/delete-message@1`, `slack/add-reaction@1`, `slack/list-channels@1`, `slack/create-channel@1`, `slack/invite-user@1`, `slack/get-user@1`, `slack/list-users@1`, `slack/upload-file@1` and `slack/verify-webhook@1` (new connection field `signingSecret`).
- 0.2.0: catalog standard v1. Errors are the common codes (`slack_refused` became `invalid_input`/`unauthorized`/
  `forbidden`/`not_found`/`conflict`/`provider_rejected` by Slack's error word, `slack_rate_limited` became
  `rate_limited`, `slack_unreachable` became `upstream_unavailable`, and no answer in time is `timeout`).
  `send-message` implements `chat/post@1` (output adds `id` and `provider`, input adds optional `threadId`). Blank
  text is refused before any request. The mapping lives in `nodes/v1/slack/lib/errors.ts`. `<node>.test.json` files.
- 0.1.0: `slack/send-message@1`, `slack/update-message@1`, `slack/webhook-send@1`.
