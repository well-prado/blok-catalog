# vercel-ai-gateway

Chat with any provider's model through Vercel's AI Gateway and one key, as llm/chat@1 and llm/embed@1.

| Node | What it does | Effects |
|---|---|---|
| `vercel-ai-gateway/chat@1` | Asks a model for the next message; its id starts with the provider: anthropic/..., openai/... `{model, system?, messages, maxTokens?, temperature?, schema?, tools?, toolChoice?, schemaName?}` → `{text, json?, toolCalls?, stopReason, model?, message, usage}` | none |
| `vercel-ai-gateway/embed@1` | Turns texts into embedding vectors. `{model, inputs, dimensions?}` → `{vectors, usage}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Vercel AI Gateway's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. `timeout`: no answer in 5 minutes; `quota_exceeded`: 402, out of balance.

## Connection

`vercel-ai-gateway`, provider `vercel-ai-gateway`:

- `apiKey`: The Vercel AI Gateway API key (secret).
- `apiBase`: Optional. Default https://ai-gateway.vercel.sh/v1; the tests point it at the fake.

```bash
blokctl connection add vercel-ai-gateway --name vercel-ai-gateway --field apiKey=<apiKey>
```

## The llm/chat@1 shape

`chat` takes and answers what every `llm/chat@1` node does, so a workflow moves between providers by changing the node
id and the model: messages `{role, content}`, an assistant turn with `toolCalls`, a `{role: "tool", toolCallId, content}`
per call; `schema` for a JSON answer (`json`); `stopReason` `end_turn`, `tool_use`, `max_tokens` or `refusal`. Append the
answer's `message` to go on. A call changes nothing outside itself: a retry only spends tokens again.

## Steps

```json
{ "name": "chat", "node": "vercel-ai-gateway/chat@1", "inputs": { "model": "anthropic/claude-opus-5", "messages": [ { "role": "user", "content": "${request.body.question}" } ], "maxTokens": 400 }, "connect": { "vercel-ai-gateway": "vercel-ai-gateway" } }
```

```json
{ "name": "embed", "node": "vercel-ai-gateway/embed@1", "inputs": { "model": "openai/text-embedding-3-small", "inputs": [ "a", "b" ] }, "connect": { "vercel-ai-gateway": "vercel-ai-gateway" } }
```

## Word by word

On a route whose trigger has a `stream` (BLOK 3.0.0-beta.34), the reply goes out while the model writes it:

```json
{
  "name": "ask",
  "node": "vercel-ai-gateway/chat@1",
  "stream": { "data": { "text": "${chunk.text}" }, "event": "text" },
  "inputs": { "model": "${request.body.model}", "messages": [{ "role": "user", "content": "${request.body.question}" }] },
  "connect": { "vercel-ai-gateway": "vercel-ai-gateway" }
}
```

Each piece is `{ "text": ".." }`. The output is the same as without a stream, so the steps after it do not change. When
nobody listens (a queue, a step with no `stream`) the node makes the plain call. A tool call is only in the output. A
reply that breaks off midway is `upstream_unavailable`, never a short answer, and a caller that leaves stops the model.

## Use it

`examples/vercel-ai-gateway-chat.json` is ejected as `workflows/v1/vercel-ai-gateway-chat/vercel-ai-gateway-chat.json`: `POST /vercel-ai-gateway/chat` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://vercel.com/docs/ai-gateway) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.2.0 (Plane CAT-90): `vercel-ai-gateway/chat@1` writes its reply in pieces on a route with a `stream`. Needs BLOK 3.0.0-beta.34.
- 0.1.0: first release.
