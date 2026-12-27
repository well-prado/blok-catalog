# telegram-assistant

An AI assistant on Telegram that remembers the conversation: people write or send a voice message, and it
answers, with your workflows as tools if you give it some. Needs BLOK 3.0.0-beta.43 or later.

| Workflow | What it does |
|---|---|
| `POST /webhooks/telegram` | Checks Telegram's secret token (401 otherwise) and queues each message with text or voice, once. Past 30 messages in 10 minutes a chat is not answered until the window passes |
| queue `telegram-assistant` | Starts the reply, one at a time in each chat |
| `telegram-assistant/reply` | One message: a voice message is downloaded and transcribed first; `/start` and `/reset` forget the conversation; anything else gets the assistant's answer |
| `telegram-assistant/answer` | **The assistant**: its model, its tools and its limits |

```bash
blokctl add recipe telegram-assistant     # also adds @blok/agent and the telegram and openai connectors
blokctl connection add telegram --name telegram --field token=<the bot's token> --field webhookSecret=<a long random text>
blokctl connection add openai --name openai --field apiKey=<sk-...>
BLOK_PUBLIC_ASSISTANT_MODEL=<model> BLOK_PUBLIC_ASSISTANT_HELLO="Hi! How can I help?" blokctl serve --workers
```

Then point the bot at the app, once. `secret_token` is the connection's `webhookSecret` (letters, digits, `_` and `-`):

```bash
curl "https://api.telegram.org/bot<token>/setWebhook" -H 'content-type: application/json' -d '{
  "url": "https://<your app>/webhooks/telegram",
  "secret_token": "<webhookSecret>",
  "allowed_updates": ["message"]
}'
```

Who the assistant is and what it knows goes in `templates/telegram-assistant.txt`; what it says when it could
not answer, in `templates/telegram-assistant-sorry.txt`. Anyone who finds the bot can write to
it, and each answer costs a call to the model: the limit per chat is in `receive`.

## Tools

The assistant is the block `@blok/agent`. Name your workflows in the step `answer` of `telegram-assistant/answer`, as the README of the recipe
`ai-agent` shows; `person` is the chat's id, checked by the secret token, for a tool's `with`. With `"use": "ask"` a person decides first, and the
answer goes out after that; what the same person writes meanwhile waits its turn. The recipe `approvals-telegram` asks
with buttons, on a bot of its own, since Telegram calls one address for each bot.

## Coming from version 1

Version 1 kept what was said in a table of its own, `telegram_assistant_messages`. An app that has it goes on working as it is: nothing changes by
itself, and this version does not bring the old conversations over.

While OpenAI refuses for too many calls the reply waits and tries again, and the answer goes out once. The job is keyed
by Telegram's update, so an update that comes twice is answered once.

Tested by `tests/telegram-assistant.test.ts` against both connectors' fakes: a conversation per person, an update sent
twice, a voice message, `/reset`, a wrong secret, a busy OpenAI and one that refuses, two messages
at once, and someone who writes without end.
