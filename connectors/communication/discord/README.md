# discord

Posts Discord messages through a webhook, or to a channel with a bot.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `discord/webhook-send@1` | Execute Webhook with `wait=true`: `{content?, username?, embeds?}` → `{status: "sent", messageId, channelId, timestamp}` | `discord_refused`, `discord_rate_limited`, `discord_unreachable` | `discord.send` |
| `discord/send-message@1` | Create Message (`POST /channels/{id}/messages`): `{channelId, content?, embeds?}` → `{status: "sent", channelId, messageId, timestamp}` | `discord_refused`, `discord_rate_limited`, `discord_unreachable` | `discord.send` |

Give `content`, `embeds` or both; Discord refuses an empty message.

- `discord_refused`: a 4xx, in Discord's words with its code: `Unknown Channel (code 10003)`, `Missing Access (code
  50001)`, `Invalid Webhook Token (code 50027)`, `Cannot send an empty message (code 50006)`, `Invalid Form Body (code
  50035)`.
- `discord_rate_limited`: a 429, with Discord's `retry_after` (seconds) in the message.
- `discord_unreachable`: no answer, a dropped connection or a 5xx; the message may have been sent.

## Connection

`discord`, provider `discord`:

- `webhookUrl`: a webhook URL (a channel's Integrations settings). Its last segment is the webhook's token, so it is a
  secret and never appears in an error. A `?thread_id=` in it is kept. Needed by `webhook-send`.
- `botToken`: the bot's token from the Developer Portal; the bot needs Send Messages in the channel. It travels only
  in the `Authorization: Bot …` header and never appears in an error. Needed by `send-message`.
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
message 400 code 50006, content over 2000 characters 400 code 50035; without `wait=true` a webhook answers 204. A test
scripts a 429, a 5xx or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints the webhookUrl, apiBase and botToken to bind
```
