# groq

Chat with open models on Groq's fast inference (Llama, gpt-oss, Qwen, ...), as llm/chat@1 with tools and structured output.

| Node | What it does | Effects |
|---|---|---|
| `groq/chat@1` | Asks a model Groq serves for the next message. A schema is sent as a best-effort json_schema (strict works on few models): json is there when the reply parses. `{model, system?, messages, maxTokens?, temperature?, schema?, tools?, toolChoice?, schemaName?}` → `{text, json?, toolCalls?, stopReason, model?, message, usage}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Groq's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. `timeout`: no answer in 5 minutes; `quota_exceeded`: 402, out of balance.

## Connection

`groq`, provider `groq`:

- `apiKey`: The Groq API key (secret).
- `apiBase`: Optional. Default https://api.groq.com/openai/v1; the tests point it at the fake.

```bash
blokctl connection add groq --name groq --field apiKey=<apiKey>
```

## The llm/chat@1 shape

`chat` takes and answers what every `llm/chat@1` node does, so a workflow moves between providers by changing the node
id and the model: messages `{role, content}`, an assistant turn with `toolCalls`, a `{role: "tool", toolCallId, content}`
per call; `schema` for a JSON answer (`json`); `stopReason` `end_turn`, `tool_use`, `max_tokens` or `refusal`. Append the
answer's `message` to go on. A call changes nothing outside itself: a retry only spends tokens again.

## Steps

```json
{ "name": "chat", "node": "groq/chat@1", "inputs": { "model": "openai/gpt-oss-120b", "messages": [ { "role": "user", "content": "${request.body.question}" } ], "maxTokens": 400 }, "connect": { "groq": "groq" } }
```

## Word by word

On a route whose trigger has a `stream` (BLOK 3.0.0-beta.34), the reply goes out while the model writes it:

```json
{
  "name": "ask",
  "node": "groq/chat@1",
  "stream": { "data": { "text": "${chunk.text}" }, "event": "text" },
  "inputs": { "model": "${request.body.model}", "messages": [{ "role": "user", "content": "${request.body.question}" }] },
  "connect": { "groq": "groq" }
}
```

Each piece is `{ "text": ".." }`. The output is the same as without a stream, so the steps after it do not change. When
nobody listens (a queue, a step with no `stream`) the node makes the plain call. A tool call is only in the output. A
reply that breaks off midway is `upstream_unavailable`, never a short answer, and a caller that leaves stops the model.

## Use it

`examples/groq-chat.json` is ejected as `workflows/v1/groq-chat/groq-chat.json`: `POST /groq/chat` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://console.groq.com/docs/api-reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.2.0 (Plane CAT-90): `groq/chat@1` writes its reply in pieces on a route with a `stream`. Needs BLOK 3.0.0-beta.34.
- 0.1.0: first release.
