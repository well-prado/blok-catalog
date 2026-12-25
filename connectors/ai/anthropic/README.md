# anthropic

Asks Claude through the Messages API, over plain `fetch`.

| Node | What it does | Implements | Effects |
|---|---|---|---|
| `anthropic/message@1` | `POST /v1/messages`: `{model, system?, messages, maxTokens}` → `{text, stopReason, usage: {inputTokens, outputTokens, input, output}}` | `llm/chat@1` | `network.read` |

```json
{
  "name": "ask",
  "node": "anthropic/message@1",
  "inputs": {
    "model": "claude-opus-5-5",
    "system": "Answer in at most three sentences.",
    "messages": [{ "role": "user", "content": "${request.body.question}" }],
    "maxTokens": 1024
  },
  "connect": { "anthropic": "anthropic" }
}
```

The app always names `model` (e.g. `claude-opus-5-5`) and `maxTokens`; there are no defaults. `text` joins the reply's
text blocks; thinking blocks are left out. `inputTokens` includes cache reads and writes.

The node sends `anthropic-version: 2026-10-21`. That version refuses `temperature`, `top_p` and `top_k` with a 400 on
every model, so the node takes none of them; steer the reply in `system` instead.

Answers, not errors: a reply cut by `maxTokens` comes back with `stopReason: "max_tokens"`; a declined request comes
back with `stopReason: "refusal"`. Check `stopReason` before trusting `text`.

## Errors

The common codes of the catalog standard (`STANDARD.md`):

| Code | When | Retryable |
|---|---|---|
| `invalid_input` | 400, 413 and other 4xx: prompt too long, bad messages, a refused parameter | no |
| `unauthorized` | 401: a wrong key, or no `apiKey` on the connection | no |
| `forbidden` | 403: the key may not use this model or resource | no |
| `not_found` | 404: an unknown model | no |
| `conflict` | 409 | no |
| `quota_exceeded` | 402 billing, or a 429 for the spend limit or credit, since waiting does not help | no |
| `rate_limited` | a 429 rate limit; the message carries the `retry-after` | yes |
| `upstream_unavailable` | 529 overloaded, 408, any 5xx, a dropped connection, nothing listening | yes |
| `timeout` | no answer within 300 s | no |

Each thrown error also carries `retryable: true | false`, as the contract's `retryable` says. No message carries the
key.

## llm/chat@1

The node implements the `llm/chat@1` family interface: it takes `model`, `messages` and `system`, and answers `text`,
`stopReason` and `usage` with `input` and `output` (the same numbers as `inputTokens` and `outputTokens`). It requires
`maxTokens`, which the interface has as optional, and it does not take the interface's `temperature`, `schema` or
`tools`: API version 2026-10-21 refuses `temperature` on every model, and tool use and structured output are left to
a later version of this node.

## Connection

`anthropic`, provider `anthropic`:

- `apiKey`: the Claude API key. Sent only in the `x-api-key` header.
- `apiBase` (optional): default `https://api.anthropic.com`; the fake in tests.

```bash
blokctl connection add anthropic --name anthropic --field apiKey=<key>
```

## Calling twice

A call changes nothing outside itself, so a restarted step asks again: it costs tokens, never a duplicate effect.

## Word by word

On a route whose trigger has a `stream` (BLOK 3.0.0-beta.34), the reply goes out while the model writes it:

```json
{
  "name": "ask",
  "node": "anthropic/message@2",
  "stream": { "data": { "text": "${chunk.text}" }, "event": "text" },
  "inputs": { "model": "${request.body.model}", "messages": [{ "role": "user", "content": "${request.body.question}" }], "maxTokens": 1000 },
  "connect": { "anthropic": "anthropic" }
}
```

Each piece is `{ "text": ".." }`. The output is the same as without a stream, so the steps after it do not change. When
nobody listens (a queue, a step with no `stream`) the node makes the plain call. A tool call is only in the output. A
reply that breaks off midway is `upstream_unavailable`, never a short answer, and a caller that leaves stops the model.

## Use it

`examples/anthropic-ask.json` is ejected as `workflows/v1/anthropic-ask/anthropic-ask.json`: `POST /ai/anthropic/ask`
for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is the Messages API on `kit/fake-http.ts`: a wrong key answers 401 `authentication_error`, a missing
`anthropic-version` or `max_tokens` answers 400, model `no-such-model` answers 404, model `fake-busy` answers 429 with
`retry-after: 7`; replies are an empty thinking block plus a text block echoing the last message, cut by `max_tokens`.
A test scripts 529, 500, spend-limit errors, refusals and dropped connections.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key
```

## anthropic/message@2 and count-tokens@1

| Node | What it does | Effects |
|---|---|---|
| `anthropic/message@2` | `POST /v1/messages` as `llm/chat@1`: `{model, maxTokens, system?, messages, temperature?, tools?, toolChoice?, schema?, cacheSystem?, effort?, stopSequences?}` → `{text, json?, toolCalls?, stopReason, refusalCategory?, message, usage: {input, output, cacheRead, cacheWrite}}` | none |
| `anthropic/count-tokens@1` | `POST /v1/messages/count_tokens`: `{model, system?, messages, tools?}` → `{inputTokens}` | none |

Both send `anthropic-version: 2023-06-01`, the version every Claude model and every platform takes, and the one on
which `temperature` (part of `llm/chat@1`) still works on the models that accept it; Claude Opus 5.5 and other recent
models refuse a non-default `temperature` with a 400 (`invalid_input`), so leave it out for them. The app always
names `model` and `maxTokens`: there are no hidden defaults.

- **Tool use**: tools are `{name, description?, inputSchema, strict?}`; `tool_use` blocks come back as `toolCalls`
  (`stopReason: "tool_use"`). To continue, append the answer's `message` (the reply's blocks as the API gave them,
  thinking blocks included, which the API wants back on a tool-use turn) and one `{role: "tool", toolCallId, content,
  isError?}` per call: consecutive tool answers become one user turn of `tool_result` blocks. The portable form (an
  assistant turn with `toolCalls`) works too. `toolChoice`: `auto`, `none`, `required` (`any`) or `{name}` (`tool`);
  Claude Opus 5.5, Sonnet 5.5 and Fable 5.1/5.2 refuse the last two with a 400 (`invalid_input`): use `auto`, name the
  tool in the prompt and set `strict: true`.
- **Structured output**: `schema` goes as `output_config.format` (`{type: "json_schema", schema}`) and the parsed reply
  comes back as `json`. Not a forced tool: the API constrains the reply itself, it works beside the app's own tools,
  and forced `tool_choice` is refused on the newest models. (`output_format` is the deprecated name of the same
  thing.)
- **Prompt caching**: `cacheSystem: true` sends the system prompt as one block with `cache_control: {type:
  "ephemeral"}` (it caches the tools before it as well). `usage.cacheWrite` and `usage.cacheRead` show it working;
  `usage.input` counts every input token, cached ones included. A prompt shorter than the model's minimum is not cached.
- **effort** sets `output_config.effort` (Claude Opus 5.5 defaults to `medium`).
- `stopReason` `max_tokens` (cut) and `refusal` (with `refusalCategory` when the API names one) are answers.

```json
{
  "name": "ask",
  "node": "anthropic/message@2",
  "inputs": {
    "model": "claude-opus-5-5",
    "maxTokens": 2000,
    "system": "You are the support assistant for Acme.",
    "cacheSystem": true,
    "messages": [{ "role": "user", "content": "${request.body.question}" }],
    "tools": [{ "name": "get_order", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] }, "strict": true }]
  },
  "connect": { "anthropic": "anthropic" }
}
```

```json
{
  "name": "size",
  "node": "anthropic/count-tokens@1",
  "inputs": { "model": "claude-opus-5-5", "messages": [{ "role": "user", "content": "${request.body.text}" }] },
  "connect": { "anthropic": "anthropic" }
}
```

Errors (STANDARD.md codes): `invalid_input` (400/413), `unauthorized` (401), `forbidden` (403), `not_found` (404, an
unknown model), `quota_exceeded` (402 billing, or a 429 for the monthly spend limit), `rate_limited` (429, with
`retry-after`; retryable), `upstream_unavailable` (5xx, 529 overloaded, no answer; retryable), `timeout` (no answer
within `timeoutMs`, default 300 s; 60 s for count-tokens). `fake/server-v2.ts` is their fake, with
`tests/message-v2.test.ts` and `tests/count-tokens.test.ts`.

## Changelog

- 0.4.0 (Plane CAT-90): `anthropic/message@2` writes its reply in pieces on a route with a `stream`. Needs BLOK 3.0.0-beta.34.
- 0.3.3: the effect is `network.read`: the call changes nothing outside, so `blokctl check` asks for no `undo`.
- 0.3.0: adds anthropic/message@2 (tools, structured output, prompt cache; implements llm/chat@1) and anthropic/count-tokens@1.
- 0.2.0: the catalog standard v1. Errors are the common codes (`anthropic_refused` became `invalid_input`,
  `unauthorized`, `forbidden`, `not_found`, `conflict` or `quota_exceeded` by status; `anthropic_rate_limited`
  became `rate_limited`; `anthropic_overloaded` and `anthropic_unreachable` became `upstream_unavailable`; no answer
  in time is `timeout`). A connection without `apiKey` fails with `unauthorized`. `implements: llm/chat@1`, with
  `usage.input` and `usage.output` added. `message.test.json` beside the contract.
- 0.1.0: `anthropic/message@1`.
