# whatsapp-assistant

An AI assistant on WhatsApp (Meta's Cloud API) that remembers the conversation: people write or send a voice message,
and it answers, with your workflows as tools if you give it some. Needs BLOK 3.0.0-beta.43 or later.

| Workflow | What it does |
|---|---|
| `GET /webhooks/whatsapp` | Meta's check of the address: gives the challenge back when the verify token is the connection's |
| `POST /webhooks/whatsapp` | Checks Meta's signature (401 otherwise) and queues each message once. Delivery statuses are left alone |
| queue `whatsapp-assistant` | Starts the reply, one at a time for each person. Past 30 messages in 10 minutes a person gets no answer |
| `whatsapp-assistant/reply` | One message: marks it read, transcribes a voice message, and has the assistant answer it. A sticker or a reaction gets no answer |
| `whatsapp-assistant/answer` | **The assistant**: its model, its tools and its limits |

```bash
blokctl add recipe whatsapp-assistant     # also adds @blok/agent and the whatsapp-cloud and openai connectors
blokctl connection add whatsapp-cloud --name whatsapp --field accessToken=<system user token> \
  --field phoneNumberId=<id> --field appSecret=<the Meta app's secret> --field verifyToken=<words you choose>
blokctl connection add openai --name openai --field apiKey=<sk-...>
BLOK_PUBLIC_ASSISTANT_MODEL=<model> blokctl serve --workers
```

In the Meta app, under WhatsApp > Configuration, the callback URL is `https://<your app>/webhooks/whatsapp` with the
same verify token; subscribe to the field `messages`.

Who the assistant is and what it knows goes in `templates/whatsapp-assistant.txt`; what it says when it could
not answer, in `templates/whatsapp-assistant-sorry.txt`. It only answers people who wrote
first: outside the 24 hours after their last message WhatsApp takes only approved templates.

## Tools

The assistant is the block `@blok/agent`. Name your workflows in the step `answer` of `whatsapp-assistant/answer`, as the README of the recipe
`ai-agent` shows; `person` is the number that wrote, checked by Meta's signature, for a tool's `with`. With `"use": "ask"` a person decides first, and the
answer goes out after that; what the same person writes meanwhile waits its turn. Keep `expiresIn`
under 24 hours: past that, WhatsApp refuses the answer.

## Coming from version 1

Version 1 kept what was said in a table of its own, `whatsapp_assistant_messages`. An app that has it goes on working as it is: nothing changes by
itself, and this version does not bring the old conversations over.

While OpenAI refuses for too many calls the reply waits and tries again, and the answer goes out once. The job is keyed
by WhatsApp's message id, so a message that Meta sends twice is answered once.

Tested by `tests/whatsapp-assistant.test.ts` against both connectors' fakes, not on a real number: a conversation per
person, a message sent twice, several messages in one webhook, a voice message, a sticker, Meta's check, a wrong
signature, a busy OpenAI and one that refuses, two messages at once, and someone who writes without end.
