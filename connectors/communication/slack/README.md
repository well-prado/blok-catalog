# slack

Posts and updates Slack messages with a bot through the Web API, or posts through an incoming webhook.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `slack/send-message@1` | `chat.postMessage`: `{channel, text, blocks?, threadTs?}` → `{status: "sent", channel, ts}` | `slack_refused`, `slack_rate_limited`, `slack_unreachable` | `slack.send` |
| `slack/update-message@1` | `chat.update` of a bot message: `{channel, ts, text, blocks?}` → `{channel, ts}` | `slack_refused`, `slack_rate_limited`, `slack_unreachable` | `slack.update` |
| `slack/webhook-send@1` | an incoming webhook (the channel is the webhook's): `{text, blocks?}` → `{status: "sent"}` | `slack_refused`, `slack_rate_limited`, `slack_unreachable` | `slack.send` |

- `slack_refused`: Slack said no, in its own words: `channel_not_found`, `not_in_channel`, `invalid_auth`,
  `message_not_found`, `msg_too_long`, a webhook's `no_service` or `invalid_payload`. The Web API answers most of these
  with HTTP 200 and `{"ok": false, "error"}`.
- `slack_rate_limited`: a 429 (with Slack's `Retry-After` in the message), or `{"ok": false, "error": "rate_limited"}`.
- `slack_unreachable`: no answer, a dropped connection, a 5xx, or Slack's `internal_error`/`fatal_error`/
  `service_unavailable`. For a post it also says the message may have been sent.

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
