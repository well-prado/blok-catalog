# openrouter

Chat with any model OpenRouter routes (Claude, GPT, Llama, Gemini, Mistral, ...) through one key, over plain
`fetch`. `openrouter/chat@1` implements `llm/chat@1`: the same input and output as `azure-openai/chat@1` and
`anthropic/message@2`, so a workflow moves between them by changing the node id and the model.

| Node | What it does | Effects |
|---|---|---|
| `openrouter/chat@1` | `POST {apiBase}/chat/completions`: `{model, models?, system?, messages, maxTokens?, temperature?, tools?, toolChoice?, schema?}` → `{text, json?, toolCalls?, stopReason, refusal?, model?, message, usage: {input, output}}` | none |

`model` is an OpenRouter id (`vendor/model`, e.g. `anthropic/claude-opus-5-5`, or `openrouter/auto`); there is no
default. `models` is OpenRouter's fallback list: when `model` fails, it tries these in order, and the answer's `model`
names the one that replied.

## The llm/chat@1 shape

- **Messages**: `{role: system | user | assistant | tool, content}`; an assistant turn that called tools carries
  `toolCalls: [{id, name, input}]`, and each answer is `{role: "tool", toolCallId, content}`. Append the answer's
  `message`, one tool message per call, and call again.
- **Tools**: `{name, description?, inputSchema, strict?}`; `toolChoice` is `auto`, `none`, `required` or `{name}`.
  Calls come back as `toolCalls` (arguments parsed), `stopReason: "tool_use"`. Not every model takes tools: OpenRouter
  routes only to providers that do, or answers 404/400.
- **Structured output**: `schema` becomes a strict `json_schema` `response_format`; the parsed reply is `json`.
- **stopReason**: `end_turn`, `tool_use`, `max_tokens` (cut by `maxTokens`), `refusal` (content filter, or the model
  refused: `refusal` holds its words), else the provider's own word. These are answers, not errors.

```json
{
  "name": "ask",
  "node": "openrouter/chat@1",
  "inputs": {
    "model": "anthropic/claude-opus-5-5",
    "models": ["openai/gpt-5"],
    "messages": [{ "role": "user", "content": "${request.body.question}" }],
    "maxTokens": 400
  },
  "connect": { "openrouter": "openrouter" }
}
```

## Word by word

On a route whose trigger has a `stream` (BLOK 3.0.0-beta.34), the reply goes out while the model writes it:

```json
{
  "name": "ask",
  "node": "openrouter/chat@1",
  "stream": { "data": { "text": "${chunk.text}" }, "event": "text" },
  "inputs": { "model": "openai/gpt-6-luna", "messages": [{ "role": "user", "content": "${request.body.question}" }] },
  "connect": { "openrouter": "openrouter" }
}
```

Each piece is `{ "text": ".." }`. The output is the same as without a stream (text, tool calls, json, usage), so the
steps after it do not change. When nobody listens (a queue, a step with no `stream`) the node makes the plain call. A
tool call or a refusal is only in the output. A reply that breaks off midway is `upstream_unavailable`, never a short
answer, and a caller that leaves stops the model.

## Errors

| Code | When | Retryable |
|---|---|---|
| `invalid_input` | 400/413/422: an unknown model, bad parameters | no |
| `unauthorized` | 401: a wrong or disabled key | no |
| `not_found` | 404: no provider serves the request (e.g. tools on a model without them) | no |
| `provider_rejected` | 403: the input was flagged by the model's moderation | no |
| `quota_exceeded` | 402: out of credits (or the key's credit limit) | no |
| `rate_limited` | 429; the message carries `retry-after` | yes |
| `upstream_unavailable` | 502/503 (the provider failed, no provider available), a 200 that carries a provider error, a dropped connection | yes |
| `timeout` | 408, or no answer within `timeoutMs` (default 300 s) | no |

(`forbidden` is declared for the family but OpenRouter's 403 is the moderation flag above.) A call changes nothing
outside itself, so a retried step only spends credits again.

## Connection

`openrouter`, provider `openrouter`:

- `apiKey`: the OpenRouter key, sent only as `Authorization: Bearer`.
- `apiBase` (optional): default `https://openrouter.ai/api/v1`; the fake in tests.
- `referer`, `title` (optional): sent as `HTTP-Referer` and `X-Title`, OpenRouter's app attribution.

```bash
blokctl connection add openrouter --name openrouter --field apiKey=<key> --field title="My App"
```

## Use it

`examples/openrouter-ask.json` is ejected as `workflows/v1/openrouter-ask/openrouter-ask.json`: `POST
/ai/openrouter/ask` for a signed-in caller, with a fallback model, every error code given a status.

## Fake and tests

`fake/server.ts` is the chat endpoint on `kit/fake-http.ts`: model `no/such-model` answers 400, `fake/busy` 429 with
`retry-after: 7`, `fake/broke` 402, `fake/slow` answers after 1.5 s, `fake/late` answers 200 with an error body, and a
message with `flagged-topic` answers 403. Replies (`fake/chat.ts`) call a tool, echo a tool's answer, fit a schema, or
echo the last message.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.2.0 (Plane CAT-89): `openrouter/chat@1` writes its reply in pieces on a route with a `stream`. Needs BLOK 3.0.0-beta.34.
- 0.1.0: `openrouter/chat@1` (llm/chat@1 with tools, structured output and fallback models).
