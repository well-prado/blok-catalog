# moonshot

Chat with Moonshot AI's Kimi models, as llm/chat@1 with tools and structured output.

| Node | What it does | Effects |
|---|---|---|
| `moonshot/chat@1` | Asks a Kimi model for the next message. `{model, system?, messages, maxTokens?, temperature?, schema?, tools?, toolChoice?, schemaName?}` → `{text, json?, toolCalls?, stopReason, model?, message, usage}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Moonshot AI's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. `timeout`: no answer in 5 minutes; `quota_exceeded`: 402, out of balance.

## Connection

`moonshot`, provider `moonshot`:

- `apiKey`: The Moonshot AI API key (secret).
- `apiBase`: Optional. Default https://api.moonshot.ai/v1; the tests point it at the fake.

```bash
blokctl connection add moonshot --name moonshot --field apiKey=<apiKey>
```

## The llm/chat@1 shape

`chat` takes and answers what every `llm/chat@1` node does, so a workflow moves between providers by changing the node
id and the model: messages `{role, content}`, an assistant turn with `toolCalls`, a `{role: "tool", toolCallId, content}`
per call; `schema` for a JSON answer (`json`); `stopReason` `end_turn`, `tool_use`, `max_tokens` or `refusal`. Append the
answer's `message` to go on. A call changes nothing outside itself: a retry only spends tokens again.

## Steps

```json
{ "name": "chat", "node": "moonshot/chat@1", "inputs": { "model": "kimi-k3.1-pro", "messages": [ { "role": "user", "content": "${request.body.question}" } ], "maxTokens": 400 }, "connect": { "moonshot": "moonshot" } }
```

## Use it

`examples/moonshot-chat.json` is ejected as `workflows/v1/moonshot-chat/moonshot-chat.json`: `POST /moonshot/chat` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://platform.moonshot.ai/docs/api/chat) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
