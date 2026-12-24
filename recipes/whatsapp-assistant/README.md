# whatsapp-assistant

An AI assistant on WhatsApp (Meta's Cloud API) that remembers the conversation: people write or send a voice message,
and it answers.

| Workflow | What it does |
|---|---|
| `GET /webhooks/whatsapp` | Meta's check of the address: gives the challenge back when the verify token is the connection's |
| `POST /webhooks/whatsapp` | Checks Meta's signature (401 otherwise) and queues each message once. Delivery statuses are left alone |
| queue `whatsapp-assistant` | One message: marks it read, transcribes a voice message, and has the assistant answer it. A sticker or a reaction gets no answer, nor does a person past 30 messages in 10 minutes |

```bash
blokctl add recipe whatsapp-assistant     # also adds the whatsapp-cloud and openai connectors
blokctl connection add whatsapp-cloud --name whatsapp --field accessToken=<system user token> \
  --field phoneNumberId=<id> --field appSecret=<the Meta app's secret> --field verifyToken=<words you choose>
blokctl connection add openai --name openai --field apiKey=<sk-...>
BLOK_PUBLIC_ASSISTANT_MODEL=<model> blokctl serve --workers
```

In the Meta app, under WhatsApp > Configuration, the callback URL is `https://<your app>/webhooks/whatsapp` with the
same verify token; subscribe to the field `messages`.

Who the assistant is and what it knows goes in `templates/whatsapp-assistant.txt`. It only answers people who wrote
first: outside the 24 hours after their last message WhatsApp takes only approved templates.

While OpenAI refuses for too many calls the job waits and tries again, and the answer goes out once. The job is keyed
by WhatsApp's message id, so a message that Meta sends twice is answered once.

Tested by `tests/whatsapp-assistant.test.ts` against both connectors' fakes, not on a real number: a conversation per
person, a message sent twice, several messages in one webhook, a voice message, a sticker, Meta's check, a wrong
signature, a busy OpenAI, and someone who writes without end.
