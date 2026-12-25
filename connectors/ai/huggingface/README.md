# huggingface

Chat with open models through Hugging Face's Inference Providers and make embeddings with them, as llm/chat@1 and llm/embed@1.

| Node | What it does | Effects |
|---|---|---|
| `huggingface/chat@1` | Asks an open model for the next message. A suffix on the model picks the provider: :fastest, :cheapest or a provider's name. `{model, system?, messages, maxTokens?, temperature?, schema?, tools?, toolChoice?, schemaName?}` → `{text, json?, toolCalls?, stopReason, model?, message, usage}` | none |
| `huggingface/embed@1` | Turns texts into embedding vectors. `{model, inputs}` → `{vectors, usage}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Hugging Face's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. `timeout`: no answer in 5 minutes; `quota_exceeded`: 402, out of balance.

## Connection

`huggingface`, provider `huggingface`:

- `apiKey`: An access token allowed to call Inference Providers (secret).
- `apiBase`: Optional. Default https://router.huggingface.co/v1; the tests point it at the fake.

```bash
blokctl connection add huggingface --name huggingface --field apiKey=<apiKey>
```

## The llm/chat@1 shape

`chat` takes and answers what every `llm/chat@1` node does, so a workflow moves between providers by changing the node
id and the model: messages `{role, content}`, an assistant turn with `toolCalls`, a `{role: "tool", toolCallId, content}`
per call; `schema` for a JSON answer (`json`); `stopReason` `end_turn`, `tool_use`, `max_tokens` or `refusal`. Append the
answer's `message` to go on. A call changes nothing outside itself: a retry only spends tokens again.

## Steps

```json
{ "name": "chat", "node": "huggingface/chat@1", "inputs": { "model": "openai/gpt-oss-120b", "messages": [ { "role": "user", "content": "${request.body.question}" } ], "maxTokens": 400 }, "connect": { "huggingface": "huggingface" } }
```

```json
{ "name": "embed", "node": "huggingface/embed@1", "inputs": { "model": "Qwen/Qwen3-Embedding-8B", "inputs": [ "a", "b" ] }, "connect": { "huggingface": "huggingface" } }
```

## Word by word

On a route whose trigger has a `stream` (BLOK 3.0.0-beta.34), the reply goes out while the model writes it:

```json
{
  "name": "ask",
  "node": "huggingface/chat@1",
  "stream": { "data": { "text": "${chunk.text}" }, "event": "text" },
  "inputs": { "model": "${request.body.model}", "messages": [{ "role": "user", "content": "${request.body.question}" }] },
  "connect": { "huggingface": "huggingface" }
}
```

Each piece is `{ "text": ".." }`. The output is the same as without a stream, so the steps after it do not change. When
nobody listens (a queue, a step with no `stream`) the node makes the plain call. A tool call is only in the output. A
reply that breaks off midway is `upstream_unavailable`, never a short answer, and a caller that leaves stops the model.

## Use it

`examples/huggingface-chat.json` is ejected as `workflows/v1/huggingface-chat/huggingface-chat.json`: `POST /huggingface/chat` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://huggingface.co/docs/inference-providers) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.2.0 (Plane CAT-90): `huggingface/chat@1` writes its reply in pieces on a route with a `stream`. Needs BLOK 3.0.0-beta.34.
- 0.1.0: first release.
