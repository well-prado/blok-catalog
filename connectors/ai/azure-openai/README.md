# azure-openai

Chat and embeddings on your Azure OpenAI deployments, over plain `fetch`: `azure-openai/chat@1` implements
`llm/chat@1` (tools, structured output) and `azure-openai/embed@1` implements `llm/embed@1`, so a workflow written
against the family runs on Azure by swapping the node id.

| Node | What it does | Effects |
|---|---|---|
| `azure-openai/chat@1` | `POST {endpoint}/openai/deployments/{deployment}/chat/completions?api-version=…`: `{model, system?, messages, maxTokens?, temperature?, tools?, toolChoice?, schema?}` → `{text, json?, toolCalls?, stopReason, refusal?, message, usage: {input, output}}` | none |
| `azure-openai/embed@1` | `POST {endpoint}/openai/deployments/{deployment}/embeddings?api-version=…`: `{model, inputs, dimensions?}` → `{vectors, usage: {input}}` | none |

`model` is the **deployment name** on your resource (Azure routes by deployment, not by model id); `deployment`
overrides it when a workflow keeps a portable model name. `apiVersion` comes from the input, else the connection,
else `2025-04-01-preview` (the version that takes `max_completion_tokens`, `json_schema` and tools on every current
model; pin another on the connection).

## The llm/chat@1 shape

- **Messages** are portable: `{role: system | user | assistant | tool, content}`. An assistant turn that called tools
  carries `toolCalls: [{id, name, input}]`; each answer is `{role: "tool", toolCallId, content}` (a non-string
  `content` is sent as JSON). The answer's `message` is the reply in this form: append it, then one tool message per
  call, and call the node again.
- **Tools** are `{name, description?, inputSchema, strict?}` (sent as `function` tools). `toolChoice` is `auto`,
  `none`, `required` or `{name}`. A call comes back as `toolCalls` with its arguments parsed, and `stopReason:
  "tool_use"`.
- **Structured output**: `schema` becomes a strict `json_schema` `response_format` (Azure's strict subset: every
  property required, `additionalProperties: false`); the parsed reply is `json` (`schemaName` names it).
- **stopReason** speaks the family's words: `end_turn` (stop), `tool_use` (tool_calls), `max_tokens` (length, a reply
  cut by `maxTokens`), `refusal` (the content filter withheld the reply, or the model refused: `refusal` holds its
  words). These are answers, not errors.

```json
{
  "name": "ask",
  "node": "azure-openai/chat@1",
  "inputs": {
    "model": "gpt-chat",
    "messages": [{ "role": "user", "content": "${request.body.question}" }],
    "maxTokens": 400,
    "tools": [{ "name": "get_order", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] } }]
  },
  "connect": { "azure-openai": "azure-openai" }
}
```

```json
{
  "name": "vectors",
  "node": "azure-openai/embed@1",
  "inputs": { "model": "embed-small", "inputs": ["${request.body.text}"] },
  "connect": { "azure-openai": "azure-openai" }
}
```

## Word by word

On a route whose trigger has a `stream` (BLOK 3.0.0-beta.34), the reply goes out while the model writes it:

```json
{
  "name": "ask",
  "node": "azure-openai/chat@1",
  "stream": { "data": { "text": "${chunk.text}" }, "event": "text" },
  "inputs": { "model": "gpt-chat", "messages": [{ "role": "user", "content": "${request.body.question}" }] },
  "connect": { "azure-openai": "azure-openai" }
}
```

Each piece is `{ "text": ".." }`. The output is the same as without a stream (text, tool calls, json, usage), so the
steps after it do not change. When nobody listens (a queue, a step with no `stream`) the node makes the plain call. A
tool call or a refusal is only in the output. A reply that breaks off midway is `upstream_unavailable`, never a short
answer, and a caller that leaves stops the model.

## Errors

| Code | When | Retryable |
|---|---|---|
| `invalid_input` | 400/413/422: a parameter the deployment refuses, a prompt too long | no |
| `unauthorized` | 401: a wrong key (the message never carries it) | no |
| `forbidden` | 403: network rules, disabled public access | no |
| `not_found` | 404: no such deployment, or a wrong endpoint | no |
| `provider_rejected` | the content filter blocked the prompt (`content_filter`, `ResponsibleAIPolicyViolation`) | no |
| `quota_exceeded` | `insufficient_quota`: the subscription's quota is spent | no |
| `rate_limited` | 429: the deployment's tokens- or requests-per-minute; the message carries `retry-after` | yes |
| `upstream_unavailable` | 5xx, a dropped connection, nothing listening | yes |
| `timeout` | no answer within `timeoutMs` (default 300 s for chat, 60 s for embeddings) | no |

A call changes nothing outside itself, so a durable run that retries it only spends tokens again.

## Connection

`azure-openai`, provider `azure-openai`:

- `endpoint`: the resource's endpoint, `https://<resource>.openai.azure.com`. It is the base URL every call starts
  from, so a test points it at the fake (there is no separate `apiBase`).
- `apiKey`: the resource's key, sent only in the `api-key` header.
- `apiVersion` (optional): the `api-version` query value.

```bash
blokctl connection add azure-openai --name azure-openai --field endpoint=https://my-resource.openai.azure.com --field apiKey=<key>
```

## Use it

`examples/azure-openai-ask.json` is ejected as `workflows/v1/azure-openai-classify/azure-openai-classify.json`:
`POST /ai/azure/classify` for a signed-in caller classifies a message with a JSON schema and answers the parsed json.

## Fake and tests

`fake/server.ts` is a resource's deployments on `kit/fake-http.ts`: a wrong key answers 401, deployment
`no-such-deployment` answers 404 `DeploymentNotFound`, `fake-busy` 429 with `retry-after: 7`, `fake-slow` answers after
1.5 s, and a message with `forbidden-topic` answers 400 `content_filter`. Replies (`fake/chat.ts`) call the first or
named tool with arguments that fit its schema, echo a tool's answer, fit a `json_schema`, or echo the last message.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key
```

## Changelog

- 0.2.0 (Plane CAT-89): `azure-openai/chat@1` writes its reply in pieces on a route with a `stream`. Needs BLOK 3.0.0-beta.34.
- 0.1.0: `azure-openai/chat@1` (llm/chat@1 with tools and structured output) and `azure-openai/embed@1` (llm/embed@1).
