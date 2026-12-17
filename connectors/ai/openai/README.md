# openai

Chat completions (with JSON-schema structured output) and embeddings on OpenAI, over plain `fetch`. Through
`apiBase` the same nodes call any OpenAI-compatible provider.

| Node | What it does | Effects |
|---|---|---|
| `openai/chat@1` | `POST /chat/completions`: `{model, messages, temperature?, maxTokens?, jsonSchema?}` → `{text, json?, refusal?, finishReason, usage: {inputTokens, outputTokens}}` | `network` |
| `openai/embed@1` | `POST /embeddings`: `{model, input: text \| [texts]}` → `{vectors (input order), usage: {inputTokens}}` | `network` |

The app always names `model`; there is no default. `maxTokens` is sent as `max_completion_tokens`. With `jsonSchema`
the call asks for strict structured output (`response_format: json_schema`, `strict: true`), so the schema must keep
OpenAI's strict subset: every property in `required`, `additionalProperties: false`. `json` is the reply parsed, present
when the reply is whole JSON.

Answers, not errors: a reply cut by `maxTokens` comes back with `finishReason: "length"` (and no `json`); a model that
declines comes back with `refusal` set and `text` empty.

## Errors

| Code | When | Retryable |
|---|---|---|
| `openai_refused` | a 4xx: bad request, wrong key (its message never carries the key, not even OpenAI's masked echo), unknown model, and a 429 for an exhausted quota, credit or spend limit, since waiting does not help | no |
| `openai_rate_limited` | a 429 rate limit; the message carries OpenAI's `retry-after` | yes |
| `openai_overloaded` | 503 (or 529) | yes |
| `openai_unreachable` | no answer, a dropped connection, a timeout, 408, any other 5xx | yes |

Each thrown error also carries `retryable: true | false`. The BLOK worker passes only `code` and `message` today, so
the flag is for a caller that reads the error object, and the column above is the rule.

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
