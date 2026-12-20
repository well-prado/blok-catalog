# anthropic

Asks Claude through the Messages API, over plain `fetch`.

| Node | What it does | Implements | Effects |
|---|---|---|---|
| `anthropic/message@1` | `POST /v1/messages`: `{model, system?, messages, maxTokens}` → `{text, stopReason, usage: {inputTokens, outputTokens, input, output}}` | `llm/chat@1` | `network` |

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

## Changelog

- 0.2.0: the catalog standard v1. Errors are the common codes (`anthropic_refused` became `invalid_input`,
  `unauthorized`, `forbidden`, `not_found`, `conflict` or `quota_exceeded` by status; `anthropic_rate_limited`
  became `rate_limited`; `anthropic_overloaded` and `anthropic_unreachable` became `upstream_unavailable`; no answer
  in time is `timeout`). A connection without `apiKey` fails with `unauthorized`. `implements: llm/chat@1`, with
  `usage.input` and `usage.output` added. `message.test.json` beside the contract.
- 0.1.0: `anthropic/message@1`.
