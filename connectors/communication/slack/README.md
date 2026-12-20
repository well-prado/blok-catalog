# slack

Posts and updates Slack messages with a bot through the Web API, or posts through an incoming webhook.

| Node | What it does | Effects |
|---|---|---|
| `slack/send-message@1` | `chat.postMessage`: `{channel, text, blocks?, threadTs?, threadId?}` → `{status: "sent", channel, ts, id, provider: "slack"}`; implements `chat/post@1` | `slack.send` |
| `slack/update-message@1` | `chat.update` of a bot message: `{channel, ts, text, blocks?}` → `{channel, ts}` | `slack.update` |
| `slack/webhook-send@1` | an incoming webhook (the channel is the webhook's): `{text, blocks?}` → `{status: "sent"}` | `slack.send` |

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

## Changelog

- 0.2.0: catalog standard v1. Errors are the common codes (`slack_refused` became `invalid_input`/`unauthorized`/
  `forbidden`/`not_found`/`conflict`/`provider_rejected` by Slack's error word, `slack_rate_limited` became
  `rate_limited`, `slack_unreachable` became `upstream_unavailable`, and no answer in time is `timeout`).
  `send-message` implements `chat/post@1` (output adds `id` and `provider`, input adds optional `threadId`). Blank
  text is refused before any request. The mapping lives in `nodes/v1/slack/lib/errors.ts`. `<node>.test.json` files.
- 0.1.0: `slack/send-message@1`, `slack/update-message@1`, `slack/webhook-send@1`.
