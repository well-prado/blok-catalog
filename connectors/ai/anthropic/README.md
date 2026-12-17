# anthropic

Asks Claude through the Messages API, over plain `fetch`.

| Node | What it does | Effects |
|---|---|---|
| `anthropic/message@1` | `POST /v1/messages`: `{model, system?, messages, maxTokens}` → `{text, stopReason, usage: {inputTokens, outputTokens}}` | `network` |

The app always names `model` (e.g. `claude-opus-5-5`) and `maxTokens`; there are no defaults. `text` joins the reply's
text blocks; thinking blocks are left out. `inputTokens` includes cache reads and writes.

The node sends `anthropic-version: 2026-10-21`. That version refuses `temperature`, `top_p` and `top_k` with a 400 on
every model, so the node takes none of them; steer the reply in `system` instead.

Answers, not errors: a reply cut by `maxTokens` comes back with `stopReason: "max_tokens"`; a declined request comes
back with `stopReason: "refusal"`. Check `stopReason` before trusting `text`.

## Errors

| Code | When | Retryable |
|---|---|---|
| `anthropic_refused` | a 4xx: bad request (prompt too long, bad messages), wrong key, unknown model, billing, and a 429 for the monthly spend limit, since waiting does not help | no |
| `anthropic_rate_limited` | a 429 rate limit; the message carries the `retry-after` | yes |
| `anthropic_overloaded` | 529 (or 503) | yes |
| `anthropic_unreachable` | no answer, a dropped connection, a timeout, 408, any other 5xx | yes |

Each thrown error also carries `retryable: true | false`. The BLOK worker passes only `code` and `message` today, so
the flag is for a caller that reads the error object, and the column above is the rule. No message carries the key.

## Connection

`anthropic`, provider `anthropic`:

- `apiKey`: the Claude API key. Sent only in the `x-api-key` header.
- `apiBase` (optional): default `https://api.anthropic.com`; the fake in tests.

```bash
blokctl connection add anthropic --name anthropic --field apiKey=<key>
```

## Calling twice

A call changes nothing outside itself, so a restarted step asks again: it costs tokens, never a duplicate effect.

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
