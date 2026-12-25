# vertex-ai

Ask Gemini models and make embeddings on Google Cloud's Vertex AI, in your own project and region.

| Node | What it does | Effects |
|---|---|---|
| `vertex-ai/generate@1` | Asks a Gemini model on Vertex AI for the next message, in text or in JSON that fits a schema. `{model, system?, messages, maxTokens?, temperature?, schema?, tools?, toolChoice?}` → `{text, json?, toolCalls?, message, stopReason, model?, usage}` | none |
| `vertex-ai/embed@1` | Turns texts into embedding vectors. `{model, inputs, dimensions?, taskType?}` → `{vectors, usage}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Vertex AI's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. `timeout`: no answer in 5 minutes; `quota_exceeded`: 402, out of balance.

## Connection

`vertex`, provider `vertex-ai`:

- `accessToken`: A Google OAuth 2.0 access token with the cloud-platform scope (secret). It lasts an hour: the app mints it from its service account.
- `project`: The Google Cloud project's id.
- `location`: A region such as us-central1 or southamerica-east1, or global.
- `apiBase`: Optional. Default https://<location>-aiplatform.googleapis.com; the tests point it at the fake.

```bash
blokctl connection add vertex-ai --name vertex --field accessToken=<accessToken> --field project=<project> --field location=<location>
```

## The llm/chat@1 shape

`generate` takes and answers what every `llm/chat@1` node does, so a workflow moves between providers by changing the node
id and the model: messages `{role, content}`, an assistant turn with `toolCalls`, a `{role: "tool", toolCallId, content}`
per call; `schema` for a JSON answer (`json`); `stopReason` `end_turn`, `tool_use`, `max_tokens` or `refusal`. Append the
answer's `message` to go on. A call changes nothing outside itself: a retry only spends tokens again.

Tool use: give `tools` (`{name, description?, inputSchema}`) and, when `stopReason` is `tool_use`, run what `toolCalls` asks for,
append `message` and one `{role: "tool", toolCallId, content}` per call, and ask again. `message` keeps Gemini's thought
signatures, which Gemini 3 and later refuse to miss: append it as it came.

## Steps

```json
{ "name": "generate", "node": "vertex-ai/generate@1", "inputs": { "model": "gemini-3-flash", "system": "be brief", "messages": [ { "role": "user", "content": "hi" } ], "maxTokens": 50 }, "connect": { "vertex": "vertex" } }
```

```json
{ "name": "embed", "node": "vertex-ai/embed@1", "inputs": { "model": "gemini-embedding-001", "inputs": [ "a", "b" ], "dimensions": 2 }, "connect": { "vertex": "vertex" } }
```

## Word by word

On a route whose trigger has a `stream` (BLOK 3.0.0-beta.34), the reply goes out while the model writes it:

```json
{
  "name": "ask",
  "node": "vertex-ai/generate@1",
  "stream": { "data": { "text": "${chunk.text}" }, "event": "text" },
  "inputs": { "model": "${request.body.model}", "messages": [{ "role": "user", "content": "${request.body.question}" }] },
  "connect": { "vertex": "vertex" }
}
```

Each piece is `{ "text": ".." }`. The output is the same as without a stream, so the steps after it do not change. When
nobody listens (a queue, a step with no `stream`) the node makes the plain call. A tool call is only in the output. A
reply that breaks off midway is `upstream_unavailable`, never a short answer, and a caller that leaves stops the model.

## Use it

`examples/vertex-ai-generate.json` is ejected as `workflows/v1/vertex-ai-generate/vertex-ai-generate.json`: `POST /vertex-ai/generate` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://cloud.google.com/vertex-ai/generative-ai/docs/model-reference/inference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.3.0 (Plane CAT-90): `vertex-ai/generate@1` writes its reply in pieces on a route with a `stream`. Needs BLOK 3.0.0-beta.34.
- 0.2.0: `vertex-ai/generate@1` takes `tools` and `toolChoice`, and answers `toolCalls` and `message`.
- 0.1.0: first release.
