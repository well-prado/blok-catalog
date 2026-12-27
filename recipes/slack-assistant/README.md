# slack-assistant

An AI assistant on Slack that remembers the conversation and uses your workflows as tools: people mention it in a channel or
write to it in private. Needs BLOK 3.0.0-beta.43 or later.

| Workflow | What it does |
|---|---|
| `POST /webhooks/slack` | Checks Slack's signature (401 otherwise), answers its check of the address, and queues each message once. What a bot wrote, an edit and a channel's other messages are left alone |
| queue `slack-assistant` | Starts the reply, one at a time in each conversation. Past 30 messages in 10 minutes a person gets no answer |
| `slack-assistant/reply` | Answers one message: in its thread, or in the private chat |
| `slack-assistant/answer` | **The assistant**: its model, its tools and its limits, on the block `@blok/agent` |

```bash
blokctl add recipe slack-assistant       # also adds @blok/agent and the slack and openai connectors
blokctl connection add slack --name slack --field botToken=<xoxb-...> --field signingSecret=<Basic Information, Signing Secret>
blokctl connection add openai --name openai --field apiKey=<sk-...>
BLOK_PUBLIC_ASSISTANT_MODEL=<model> blokctl serve --workers
```

In the Slack app: the bot scopes `chat:write`, `app_mentions:read` and `im:history`; Event Subscriptions with the request URL
`https://<your app>/webhooks/slack` and the bot events `app_mention` and `message.im`; and, in App Home, let people write to it.

Who it is and what it knows goes in `templates/slack-assistant.txt`; what it says when it could not answer, in
`templates/slack-assistant-sorry.txt`.

## Conversations

A thread is one conversation, shared by whoever mentions the assistant in it: do not give it there what only one of them may see.
A private chat is another. In a thread, each new message has to mention it again.

## Tools

Name your workflows in the step `answer` of `slack-assistant/answer`, as the README of the recipe `ai-agent` shows. `person` is
the Slack id of who wrote, checked by the signature: `"with": { "person": "${request.body.person}" }`.

With `"use": "ask"` a person decides first. The recipe `approvals-slack` asks with buttons in the same Slack app, and the assistant
answers once they press. The others in that conversation wait meanwhile.

Tested by `tests/slack-assistant.test.ts` against fakes, not on a real workspace: threads, a private chat, an event sent twice, a
tool that waits for a button, a wrong signature and a model that refuses.
