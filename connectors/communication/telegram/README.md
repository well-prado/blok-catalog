# telegram

Sends messages with a Telegram bot through the Bot API.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `telegram/send-message@1` | `sendMessage` to a chat id or `@channel`: `{chatId, text, parseMode?, disableNotification?}` → `{status: "sent", chatId, messageId, date}` | `invalid_input` (400, blank text), `unauthorized` (401, a wrong token), `forbidden` (403, bot blocked or not in the chat), `not_found` (chat not found), `conflict` (409), `rate_limited` (429, with Telegram's `retry after`), `upstream_unavailable` (a 5xx, a dropped or refused connection), `timeout` (no answer in 10 s: the message may have been sent) | `telegram.send` |

The codes are the catalog's common ones (`STANDARD.md`); `rate_limited` and `upstream_unavailable` are retryable,
and a retried step that already started answers `maybe_sent` instead of sending again. It does not declare
`chat/post@1`: it requires `chatId`, which that interface does not have.

## Example step

```json
{
  "name": "notify",
  "node": "telegram/send-message@1",
  "inputs": { "chatId": "${request.body.chatId}", "text": "New order ${order.id}", "parseMode": "HTML" },
  "connect": { "telegram": "telegram" }
}
```

## Connection

`telegram`, provider `telegram`:

- `token`: the bot token @BotFather gives. It travels only in the request path and never appears in an error.
- `apiBase` (optional): a self-hosted Bot API server, or the fake. Default `https://api.telegram.org`.

```bash
blokctl connection add telegram --name telegram --field token=<bot token>
```

## Sending twice

Telegram takes no idempotency key and has no way to read whether a message went out. So the node sends only when
`ctx.stepStarts` is 1. A step that has started before (a crash or a timeout after it began) sends nothing and answers
`{"status": "maybe_sent", "chatId"}`: the workflow decides whether a possible duplicate is worth a second send.
`upstream_unavailable` and `timeout` also say the message may have been sent.

## Use it

`examples/telegram-notify.json` is ejected as `workflows/v1/telegram-notify/telegram-notify.json`: `POST
/telegram/notify` for a signed-in caller, rate limited, every error code given a status. It passes `blokctl check`.

## Fake and tests

`fake/server.ts` is the Bot API's `sendMessage` on `kit/fake-http.ts`: a wrong token answers 401 `Unauthorized`, chat
`-404` answers 400 `chat not found`, empty text answers 400; a test scripts 429, 5xx or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token, to bind as apiBase and token
```

`send-message.test.json` beside the contract holds the cases `blokctl test` runs without network (blank text, an
unreachable API).

## Changelog

- 0.2.0: catalog standard v1. Errors are the common codes (`telegram_refused` became `invalid_input`/`unauthorized`/
  `forbidden`/`not_found`/`conflict` by Telegram's status, `telegram_rate_limited` became `rate_limited`,
  `telegram_unreachable` became `upstream_unavailable`, and a request with no answer in time is `timeout`); blank text
  is refused before sending; `send-message.test.json`.
- 0.1.0: `telegram/send-message@1`.
