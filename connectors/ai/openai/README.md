# openai

Chat completions (with JSON-schema structured output) and embeddings on OpenAI, over plain `fetch`. Through
`apiBase` the same nodes call any OpenAI-compatible provider.

| Node | What it does | Implements | Effects |
|---|---|---|---|
| `openai/chat@1` | `POST /chat/completions`: `{model, system?, messages, temperature?, maxTokens?, jsonSchema? \| schema?}` → `{text, json?, refusal?, finishReason, stopReason, usage: {inputTokens, outputTokens, input, output}}` | `llm/chat@1` | `network` |
| `openai/embed@1` | `POST /embeddings`: `{model, input: text \| [texts] \| inputs: [texts], dimensions?}` → `{vectors (input order), usage: {inputTokens, input}}` | `llm/embed@1` | `network` |

```json
{
  "name": "ask",
  "node": "openai/chat@1",
  "inputs": {
    "model": "gpt-6-luna",
    "system": "Answer in at most three sentences.",
    "messages": [{ "role": "user", "content": "${request.body.question}" }],
    "maxTokens": 400
  },
  "connect": { "openai": "openai" }
}
```

```json
{
  "name": "vectors",
  "node": "openai/embed@1",
  "inputs": { "model": "text-embedding-3-small", "inputs": ["${request.body.text}"], "dimensions": 512 },
  "connect": { "openai": "openai" }
}
```

The app always names `model`; there is no default. `maxTokens` is sent as `max_completion_tokens`. With `jsonSchema`
the call asks for strict structured output (`response_format: json_schema`, `strict: true`), so the schema must keep
OpenAI's strict subset: every property in `required`, `additionalProperties: false`. `json` is the reply parsed, present
when the reply is whole JSON.

Answers, not errors: a reply cut by `maxTokens` comes back with `finishReason: "length"` (and no `json`); a model that
declines comes back with `refusal` set and `text` empty.

## Errors

The common codes of the catalog standard (`STANDARD.md`), the same for both nodes:

| Code | When | Retryable |
|---|---|---|
| `invalid_input` | 400 and other 4xx: a bad request, a content policy refusal of the request, an empty list; or neither `input` nor `inputs` (embed) | no |
| `unauthorized` | 401: a wrong key (the message never carries the key, not even OpenAI's masked echo), or no `apiKey` on the connection | no |
| `forbidden` | 403: the key may not use this model or region | no |
| `not_found` | 404: an unknown model | no |
| `conflict` | 409 | no |
| `quota_exceeded` | a 429 for an exhausted quota, credit or spend limit, since waiting does not help | no |
| `rate_limited` | a 429 rate limit; the message carries OpenAI's `retry-after` | yes |
| `upstream_unavailable` | 503 overloaded, 408, any 5xx, a dropped connection, nothing listening | yes |
| `timeout` | no answer in time (300 s for chat, 120 s for embed) | no |

Each thrown error also carries `retryable: true | false`, as the contract's `retryable` says.

## Family interfaces

- `openai/chat@1` implements `llm/chat@1`: `system` (sent as a first system message), `schema` (the same as
  `jsonSchema`) and `stopReason` (the same as `finishReason`) were added for it, and `usage` also answers `input` and
  `output`. It does not take the interface's `tools` yet.
- `openai/embed@1` implements `llm/embed@1`: it takes `inputs` (a list) beside `input`, and `dimensions`, and `usage`
  also answers `input`.

## Connection

`openai`, provider `openai`:

- `apiKey`: the API key. Sent only in the `Authorization` header.
- `apiBase` (optional): the base URL up to `/v1`; default `https://api.openai.com/v1`. Another provider's
  OpenAI-compatible URL, or the fake.
- `organization` (optional): sent as `OpenAI-Organization`.

```bash
blokctl connection add openai --name openai --field apiKey=<key>
```

## Calling twice

A call changes nothing outside itself, so a restarted step asks again: it costs tokens, never a duplicate effect.
No idempotency key is sent.

## Use it

The nodes share `nodes/v1/openai/lib/client.ts`: eject `nodes/v1/openai/` whole.
`examples/openai-ask.json` is ejected as `workflows/v1/openai-ask/openai-ask.json`: `POST /ai/openai/ask` for a
signed-in caller, rate limited, every error code given a status. Change its `model` to one your account serves.

## Fake and tests

`fake/server.ts` is Chat Completions and Embeddings on `kit/fake-http.ts`: a wrong key answers 401, model
`no-such-model` answers 404, model `fake-busy` answers 429 with `retry-after: 7`; replies echo the last message (or a
value fitting the `json_schema`), and `max_completion_tokens` cuts them. A test scripts 503, 500, quota errors,
refusals and dropped connections.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key
```

## Changelog

- 0.2.0: the catalog standard v1. Errors are the common codes (`openai_refused` became `invalid_input`,
  `unauthorized`, `forbidden`, `not_found`, `conflict` or `quota_exceeded`; `openai_rate_limited` became
  `rate_limited`; `openai_overloaded` and `openai_unreachable` became `upstream_unavailable`; no answer in time is
  `timeout`). A connection without `apiKey` fails with `unauthorized`. `chat` implements `llm/chat@1` (new `system`,
  `schema`, `stopReason`, `usage.input`/`output`); `embed` implements `llm/embed@1` (new `inputs`, `dimensions`,
  `usage.input`; `input` is no longer required when `inputs` is given). The shared HTTP code moved to
  `nodes/v1/openai/lib/client.ts`. A `<node>.test.json` beside each contract.
- 0.1.0: `openai/chat@1`, `openai/embed@1`.
