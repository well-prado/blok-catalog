# discord

Posts, reads, edits and deletes Discord messages, reacts, makes threads and channels, gives roles and checks slash
commands, with a bot; or posts through a webhook.

| Node | What it does | Effects |
|---|---|---|
| `discord/webhook-send@1` | Execute Webhook with `wait=true`: `{content?, text?, username?, embeds?, threadId?}` → `{status: "sent", messageId, channelId, timestamp, id, provider: "discord"}`; implements `chat/post@1` | `discord.send` |
| `discord/send-message@1` | Create Message (`POST /channels/{id}/messages`): `{channelId, content?, embeds?}` → `{status: "sent", channelId, messageId, timestamp}` | `discord.send` |
| `discord/list-messages@1` | Lists a channel's messages, newest first. `{channelId, limit?, before?, after?}` → `{messages}` | none |
| `discord/edit-message@1` | Changes a message the bot posted. Repeating it leaves the message as it is. `{channelId, messageId, content?, embeds?}` → `{messageId}` | `discord.send` |
| `discord/delete-message@1` | Deletes a message. `{channelId, messageId}` → `{deleted}` | `discord.delete` |
| `discord/add-reaction@1` | Reacts to a message. Repeating it leaves one reaction. `{channelId, messageId, emoji}` → `{added}` | `discord.write` |
| `discord/create-thread@1` | Opens a thread, from a message or on its own in the channel. `{channelId, name, messageId?}` → `{status, threadId?}` | `discord.write` |
| `discord/list-channels@1` | Lists a server's channels, in the order of its sidebar. `{guildId}` → `{channels}` | none |
| `discord/create-channel@1` | Creates a channel in a server. `{guildId, name, type?, topic?, parentId?}` → `{status, channelId?}` | `discord.write` |
| `discord/find-members@1` | Finds a server's members whose name or nickname starts with a text. `{guildId, query, limit?}` → `{members}` | none |
| `discord/list-roles@1` | Lists a server's roles. `{guildId}` → `{roles}` | none |
| `discord/set-role@1` | Gives a member a role, or takes it away. Repeating it changes nothing. `{guildId, userId, roleId, has, reason?}` → `{has}` | `discord.write` |
| `discord/verify-interaction@1` | Checks that a slash command, button or form comes from Discord (Ed25519 signature over the raw body, 5 minutes at most) and answers it, parsed. `{signature, timestamp, body}` → `{type, isPing, interaction}` | none |

Give `content` (or `text`), `embeds` or both: an empty message, or a `channelId` that is not a numeric id, is refused
with `invalid_input` before any request.

Both nodes answer the catalog's common error codes (`STANDARD.md`), picked by Discord's HTTP status, in Discord's
words with its code:

- `invalid_input`: a 400 (`Invalid Form Body (code 50035)`, `Cannot send an empty message (code 50006)`).
- `unauthorized`: a 401 (`Invalid Webhook Token (code 50027)`, a wrong bot token).
- `forbidden`: a 403 (`Missing Access (code 50001)`, `Missing Permissions (code 50013)`).
- `not_found`: a 404 (`Unknown Channel (code 10003)`, `Unknown Webhook (code 10015)`).
- `conflict`: a 409.
- `rate_limited` (retryable): a 429, with Discord's `retry_after` (seconds) in the message.
- `upstream_unavailable` (retryable): a refused or dropped connection, or a 5xx; the message may have been sent.
- `timeout`: no answer in 10 s; the message may have been sent.

`webhook-send` implements `chat/post@1` (`interfaces/chat/post@1.json`): `text` is the interface's name for
`content`, `threadId` posts in a thread of the webhook's channel, `id` is the message id (empty when `maybe_sent`).
`send-message` does not: it requires `channelId`, which that interface does not have.

## Example step

```json
{
  "name": "notify",
  "node": "discord/webhook-send@1",
  "inputs": { "content": "Deploy ${request.body.version} finished", "username": "Deployer" },
  "connect": { "discord": "discord" }
}
```

```json
{
  "name": "post",
  "node": "discord/send-message@1",
  "inputs": { "channelId": "1200000000000000001", "embeds": [{ "title": "New order", "description": "${order.id}" }] },
  "connect": { "discord": "discord" }
}
```

## Connection

`discord`, provider `discord`:

- `webhookUrl`: a webhook URL (a channel's Integrations settings). Its last segment is the webhook's token, so it is a
  secret and never appears in an error. A `?thread_id=` in it is kept. Needed by `webhook-send`.
- `botToken`: the bot's token from the Developer Portal; the bot needs Send Messages in the channel. It travels only
  in the `Authorization: Bot …` header and never appears in an error. Needed by `send-message`.
- `publicKey` (optional): the application's public key (General Information). Needed by `verify-interaction`.
- `apiBase` (optional): the REST API base, or the fake. Default `https://discord.com/api/v10`.

```bash
blokctl connection add discord --name discord --field webhookUrl=<webhook URL> --field botToken=<bot token>
```

## Sending twice

Discord takes no idempotency key on a webhook, and a bot message's `nonce` dedupes for a few minutes only. So both
nodes post only when `ctx.stepStarts` is 1. A step that has started before (a crash or a timeout after it began) posts
nothing and answers `{"status": "maybe_sent", …}`: the workflow decides whether a possible duplicate is worth a second
post.

Discord acts on `@everyone`, `@here` and role mentions in `content`. When the content comes from a caller, strip or
escape them before this node.

## Use it

`examples/discord-notify.json` is ejected as `workflows/v1/discord-notify/discord-notify.json`: `POST /discord/notify`
for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is Execute Webhook and Create Message on `kit/fake-http.ts`: an unknown webhook id answers 404
`Unknown Webhook`, a wrong webhook token 401 `Invalid Webhook Token`, a wrong bot token 401 `401: Unauthorized`,
channel `1200000000000000404` answers 404 `Unknown Channel`, a non-numeric channel 400 `Invalid Form Body`, an empty
message 400 code 50006 (the nodes refuse one first), content over 2000 characters 400 code 50035; without `wait=true` a webhook answers 204. A test
scripts a 429, a 5xx or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints the webhookUrl, apiBase and botToken to bind
```

Each contract has a `<node>.test.json` beside it with the cases `blokctl test` runs without network.

## More steps

The bot needs, in the server, the permission each node uses: Read Message History, Manage Messages (for others' messages),
Add Reactions, Create Public Threads, Manage Channels, Manage Roles. Reading `content` and `find-members` also need the
Message Content and Server Members intents turned on in the Developer Portal.

`verify-interaction` is the first step of the address Discord calls for slash commands and buttons. When `isPing` is true,
answer `{ "type": 1 }`. Discord also calls with a wrong signature on purpose and expects a 401: give `invalid_signature`
that status in the trigger's `errors`. The answer must leave in 3 seconds.

```json
{ "name": "listMessages", "node": "discord/list-messages@1", "inputs": { "channelId": "10", "limit": 5, "after": "9" }, "connect": { "discord": "discord" } }
```

```json
{ "name": "editMessage", "node": "discord/edit-message@1", "inputs": { "channelId": "10", "messageId": "11", "content": "Done" }, "connect": { "discord": "discord" } }
```

```json
{ "name": "deleteMessage", "node": "discord/delete-message@1", "inputs": { "channelId": "10", "messageId": "11" }, "connect": { "discord": "discord" } }
```

```json
{ "name": "addReaction", "node": "discord/add-reaction@1", "inputs": { "channelId": "10", "messageId": "11", "emoji": "party:77" }, "connect": { "discord": "discord" } }
```

```json
{ "name": "createThread", "node": "discord/create-thread@1", "inputs": { "channelId": "10", "name": "Bug 7", "messageId": "11" }, "connect": { "discord": "discord" } }
```

```json
{ "name": "listChannels", "node": "discord/list-channels@1", "inputs": { "guildId": "1" }, "connect": { "discord": "discord" } }
```

```json
{ "name": "createChannel", "node": "discord/create-channel@1", "inputs": { "guildId": "1", "name": "launch", "type": "forum" }, "connect": { "discord": "discord" } }
```

```json
{ "name": "findMembers", "node": "discord/find-members@1", "inputs": { "guildId": "1", "query": "ad", "limit": 5 }, "connect": { "discord": "discord" } }
```

```json
{ "name": "listRoles", "node": "discord/list-roles@1", "inputs": { "guildId": "1" }, "connect": { "discord": "discord" } }
```

```json
{ "name": "setRole", "node": "discord/set-role@1", "inputs": { "guildId": "1", "userId": "5", "roleId": "8", "has": true, "reason": "Bought it" }, "connect": { "discord": "discord" } }
```

```json
{ "name": "verifyInteraction", "node": "discord/verify-interaction@1", "inputs": { "signature": "${request.headers.x-signature-ed25519}", "timestamp": "${request.headers.x-signature-timestamp}", "body": "${request.rawBody}" }, "connect": { "discord": "discord" } }
```

## Changelog

- 0.3.0: `discord/list-messages@1`, `discord/edit-message@1`, `discord/delete-message@1`, `discord/add-reaction@1`, `discord/create-thread@1`, `discord/list-channels@1`, `discord/create-channel@1`, `discord/find-members@1`, `discord/list-roles@1`, `discord/set-role@1` and `discord/verify-interaction@1` (new connection field `publicKey`).
- 0.2.0: catalog standard v1. Errors are the common codes (`discord_refused` became `invalid_input`/`unauthorized`/
  `forbidden`/`not_found`/`conflict` by Discord's status, `discord_rate_limited` became `rate_limited`,
  `discord_unreachable` became `upstream_unavailable`, and no answer in time is `timeout`); the mapping lives in
  `nodes/v1/discord/lib/errors.ts`. `webhook-send` implements `chat/post@1` (input adds optional `text` and
  `threadId`, output adds `id` and `provider`). An empty message and a non-numeric `channelId` are refused before any
  request. `<node>.test.json` files.
- 0.1.0: `discord/webhook-send@1`, `discord/send-message@1`.
