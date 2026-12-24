# xai

Chat with xAI's Grok models, as llm/chat@1 with tools and structured output, and make images with them.

| Node | What it does | Effects |
|---|---|---|
| `xai/chat@1` | Asks a Grok model for the next message. `{model, system?, messages, maxTokens?, temperature?, schema?, tools?, toolChoice?, schemaName?}` → `{text, json?, toolCalls?, stopReason, model?, message, usage}` | none |
| `xai/generate-image@1` | Makes images from a description. `{model, prompt, count?, aspectRatio?}` → `{images}` | `xai.image` |

Errors are the catalog's common codes (STANDARD.md), the message in xAI's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. `timeout`: no answer in 5 minutes; `quota_exceeded`: 402, out of balance.

## Connection

`xai`, provider `xai`:

- `apiKey`: The xAI API key (secret).
- `apiBase`: Optional. Default https://api.x.ai/v1; the tests point it at the fake.

```bash
blokctl connection add xai --name xai --field apiKey=<apiKey>
```

## The llm/chat@1 shape

`chat` takes and answers what every `llm/chat@1` node does, so a workflow moves between providers by changing the node
id and the model: messages `{role, content}`, an assistant turn with `toolCalls`, a `{role: "tool", toolCallId, content}`
per call; `schema` for a JSON answer (`json`); `stopReason` `end_turn`, `tool_use`, `max_tokens` or `refusal`. Append the
answer's `message` to go on. A call changes nothing outside itself: a retry only spends tokens again.

## Steps

```json
{ "name": "chat", "node": "xai/chat@1", "inputs": { "model": "grok-4", "messages": [ { "role": "user", "content": "${request.body.question}" } ], "maxTokens": 400 }, "connect": { "xai": "xai" } }
```

```json
{ "name": "generateImage", "node": "xai/generate-image@1", "inputs": { "model": "m2", "prompt": "a red block" }, "connect": { "xai": "xai" } }
```

## Use it

`examples/xai-chat.json` is ejected as `workflows/v1/xai-chat/xai-chat.json`: `POST /xai/chat` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.x.ai/docs/api-reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
