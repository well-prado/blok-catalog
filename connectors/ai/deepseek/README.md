# deepseek

Chat with DeepSeek's models, as llm/chat@1 with tools and JSON answers.

| Node | What it does | Effects |
|---|---|---|
| `deepseek/chat@1` | Asks a DeepSeek model for the next message. A schema goes in words with JSON mode, since DeepSeek has no json_schema format: check json before trusting it. `{model, system?, messages, maxTokens?, temperature?, schema?, tools?, toolChoice?}` → `{text, json?, toolCalls?, stopReason, model?, message, usage}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in DeepSeek's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. `timeout`: no answer in 5 minutes; `quota_exceeded`: 402, out of balance.

## Connection

`deepseek`, provider `deepseek`:

- `apiKey`: The DeepSeek API key (secret).
- `apiBase`: Optional. Default https://api.deepseek.com; the tests point it at the fake.

```bash
blokctl connection add deepseek --name deepseek --field apiKey=<apiKey>
```

## The llm/chat@1 shape

`chat` takes and answers what every `llm/chat@1` node does, so a workflow moves between providers by changing the node
id and the model: messages `{role, content}`, an assistant turn with `toolCalls`, a `{role: "tool", toolCallId, content}`
per call; `schema` for a JSON answer (`json`); `stopReason` `end_turn`, `tool_use`, `max_tokens` or `refusal`. Append the
answer's `message` to go on. A call changes nothing outside itself: a retry only spends tokens again.

## Steps

```json
{ "name": "chat", "node": "deepseek/chat@1", "inputs": { "model": "deepseek-flash", "messages": [ { "role": "user", "content": "${request.body.question}" } ], "maxTokens": 400 }, "connect": { "deepseek": "deepseek" } }
```

## Word by word

On a route whose trigger has a `stream` (BLOK 3.0.0-beta.34), the reply goes out while the model writes it:

```json
{
  "name": "ask",
  "node": "deepseek/chat@1",
  "stream": { "data": { "text": "${chunk.text}" }, "event": "text" },
  "inputs": { "model": "${request.body.model}", "messages": [{ "role": "user", "content": "${request.body.question}" }] },
  "connect": { "deepseek": "deepseek" }
}
```

Each piece is `{ "text": ".." }`. The output is the same as without a stream, so the steps after it do not change. When
nobody listens (a queue, a step with no `stream`) the node makes the plain call. A tool call is only in the output. A
reply that breaks off midway is `upstream_unavailable`, never a short answer, and a caller that leaves stops the model.

## Use it

`examples/deepseek-chat.json` is ejected as `workflows/v1/deepseek-chat/deepseek-chat.json`: `POST /deepseek/chat` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://api-docs.deepseek.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.2.0 (Plane CAT-90): `deepseek/chat@1` writes its reply in pieces on a route with a `stream`. Needs BLOK 3.0.0-beta.34.
- 0.1.0: first release.
