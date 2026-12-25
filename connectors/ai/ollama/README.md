# ollama

Chat with models that run on your own machine or server and make embeddings with them through Ollama, as llm/chat@1 and llm/embed@1.

| Node | What it does | Effects |
|---|---|---|
| `ollama/chat@1` | Asks a model on an Ollama server for the next message. A schema constrains the reply. `{model, system?, messages, maxTokens?, temperature?, schema?, tools?}` → `{text, json?, toolCalls?, stopReason, model?, message, usage}` | none |
| `ollama/embed@1` | Turns texts into embedding vectors on an Ollama server. `{model, inputs, dimensions?}` → `{vectors, usage}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Ollama's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. `timeout`: no answer in 5 minutes; `quota_exceeded`: 402, out of balance.

## Connection

`ollama`, provider `ollama`:

- `apiBase`: Optional. The Ollama server; default http://localhost:11434.
- `apiKey`: Optional. For Ollama's cloud or a proxy that asks for a Bearer token (secret).

```bash
blokctl connection add ollama --name ollama 
```

The app's own nodes reach the server directly, so it can sit on a private network. A model must be pulled first
(`ollama pull <model>`): one that is not there is `not_found`.

## The llm/chat@1 shape

`chat` takes and answers what every `llm/chat@1` node does, so a workflow moves between providers by changing the node
id and the model: messages `{role, content}`, an assistant turn with `toolCalls`, a `{role: "tool", toolCallId, content}`
per call; `schema` for a JSON answer (`json`); `stopReason` `end_turn`, `tool_use`, `max_tokens` or `refusal`. Append the
answer's `message` to go on. A call changes nothing outside itself: a retry only spends tokens again.

## Steps

```json
{ "name": "chat", "node": "ollama/chat@1", "inputs": { "model": "qwen3", "messages": [ { "role": "user", "content": "${request.body.question}" } ], "maxTokens": 400 }, "connect": { "ollama": "ollama" } }
```

```json
{ "name": "embed", "node": "ollama/embed@1", "inputs": { "model": "embeddinggemma", "inputs": [ "a", "b" ] }, "connect": { "ollama": "ollama" } }
```

## Word by word

On a route whose trigger has a `stream` (BLOK 3.0.0-beta.34), the reply goes out while the model writes it:

```json
{
  "name": "ask",
  "node": "ollama/chat@1",
  "stream": { "data": { "text": "${chunk.text}" }, "event": "text" },
  "inputs": { "model": "${request.body.model}", "messages": [{ "role": "user", "content": "${request.body.question}" }] },
  "connect": { "ollama": "ollama" }
}
```

Each piece is `{ "text": ".." }`. The output is the same as without a stream, so the steps after it do not change. When
nobody listens (a queue, a step with no `stream`) the node makes the plain call. A tool call is only in the output. A
reply that breaks off midway is `upstream_unavailable`, never a short answer, and a caller that leaves stops the model.

## Use it

`examples/ollama-chat.json` is ejected as `workflows/v1/ollama-chat/ollama-chat.json`: `POST /ollama/chat` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.ollama.com/api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.2.0 (Plane CAT-90): `ollama/chat@1` writes its reply in pieces on a route with a `stream`. Needs BLOK 3.0.0-beta.34.
- 0.1.0: first release.
