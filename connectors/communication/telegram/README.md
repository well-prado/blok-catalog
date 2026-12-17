# telegram

Sends messages with a Telegram bot through the Bot API.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `telegram/send-message@1` | `sendMessage` to a chat id or `@channel`: `{chatId, text, parseMode?, disableNotification?}` → `{status: "sent", chatId, messageId, date}` | `telegram_refused` (4xx: unknown chat, bot blocked, wrong token), `telegram_rate_limited` (429, with Telegram's `retry after`), `telegram_unreachable` (no answer, a dropped connection, a 5xx) | `telegram.send` |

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
`telegram_unreachable` also says the message may have been sent.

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
