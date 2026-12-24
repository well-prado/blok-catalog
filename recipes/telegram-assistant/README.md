# telegram-assistant

An AI assistant on Telegram that remembers the conversation: people write or send a voice message, and it answers.

| Workflow | What it does |
|---|---|
| `POST /webhooks/telegram` | Checks Telegram's secret token (401 otherwise) and queues each message with text or voice, once. Past 30 messages in 10 minutes a chat is not answered until the window passes |
| queue `telegram-assistant` | One message: a voice message is downloaded and transcribed first; `/start` and `/reset` forget the conversation; anything else gets the assistant's answer, which is kept with the question |

```bash
blokctl add recipe telegram-assistant     # also adds the telegram and openai connectors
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

Who the assistant is and what it knows goes in `templates/telegram-assistant.txt`. Anyone who finds the bot can write to
it, and each answer costs a call to the model: the limit per chat is in `receive`.

While OpenAI refuses for too many calls the job waits and tries again, and the answer goes out once. The job is keyed
by Telegram's update, so an update that comes twice is answered once.

Tested by `tests/telegram-assistant.test.ts` against both connectors' fakes: a conversation per person, an update sent
twice, a voice message, `/reset`, a wrong secret, a busy OpenAI, and someone who writes without end.
