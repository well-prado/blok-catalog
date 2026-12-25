# gemini

Generates text or JSON-schema structured output, and embeds text, with Google's Gemini API, over plain `fetch`.

| Node | What it does | Implements | Effects |
|---|---|---|---|
| `gemini/generate@1` | `models/{model}:generateContent`: `{model, prompt \| messages \| contents, systemInstruction? \| system?, maxTokens?, temperature?, jsonSchema? \| schema?, tools?, toolChoice?}` → `{text, json?, toolCalls?, message, finishReason, stopReason, usage: {inputTokens, outputTokens, input, output}}` | `llm/chat@1` | `network.read` |
| `gemini/embed@1` | `models/{model}:embedContent` for `{model, text}`, `:batchEmbedContents` for `{model, inputs: [texts]}`, `dimensions?` → `{vector, vectors, usage: {inputTokens, input}}` | `llm/embed@1` | `network.read` |

```json
{
  "name": "classify",
  "node": "gemini/generate@1",
  "inputs": {
    "model": "gemini-3.8-flash",
    "system": "Classify the sentiment of the user's text.",
    "messages": [{ "role": "user", "content": "${request.body.text}" }],
    "maxTokens": 200,
    "schema": { "type": "object", "properties": { "sentiment": { "type": "string", "enum": ["positive", "neutral", "negative"] } } }
  },
  "connect": { "gemini": "gemini" }
}
```

```json
{
  "name": "vectors",
  "node": "gemini/embed@1",
  "inputs": { "model": "gemini-embedding-001", "inputs": ["${request.body.text}"], "dimensions": 768 },
  "connect": { "gemini": "gemini" }
}
```

The app always names `model` (e.g. `gemini-3.8-flash`, `gemini-embedding-001`); there is no default. Give `prompt` for
one user turn, `messages` (`{role: user | assistant | system, content}`, as `llm/chat@1` takes them: `assistant`
becomes `model`, `system` joins the system instruction), or `contents` in the API's shape (`contents` wins, then
`messages`, then `prompt`). Neither is `invalid_input`, before any call. With `jsonSchema` the call sets
`responseMimeType: application/json` and `responseJsonSchema`, and `json` is the reply parsed, present when the reply
is whole JSON. Thought parts stay out of `text`; thinking tokens count in `outputTokens`, as they are billed.

Answers, not errors: a reply cut by `maxTokens` comes back with `finishReason: "MAX_TOKENS"` (and no `json`); a reply
stopped for safety comes back with that `finishReason`. A prompt Gemini blocks outright (no candidate at all) is
`provider_rejected`, with the block reason.

## Errors

The common codes of the catalog standard (`STANDARD.md`):

| Code | When | Retryable |
|---|---|---|
| `invalid_input` | a 400 (bad request, payload too large); or no prompt, messages or contents (generate), no text or inputs (embed) | no |
| `unauthorized` | an invalid key (Gemini answers 400 `API key not valid`), or no `apiKey` on the connection | no |
| `forbidden` | 403 `PERMISSION_DENIED` | no |
| `not_found` | 404: an unknown model | no |
| `conflict` | 409 | no |
| `provider_rejected` | generate only: a prompt Gemini blocks outright | no |
| `rate_limited` | a 429 `RESOURCE_EXHAUSTED`; the message carries Gemini's retry delay | yes |
| `upstream_unavailable` | 503 overloaded, 408, any 5xx, a dropped connection, nothing listening | yes |
| `timeout` | no answer in time (300 s for generate, 120 s for embed) | no |

Each thrown error also carries `retryable: true | false`, as the contract's `retryable` says. No message carries the
key.

## Family interfaces

- `gemini/generate@1` implements `llm/chat@1`: `messages`, `system`, `temperature`, `schema` (the same as
  `jsonSchema`) and `stopReason` (the same as `finishReason`) were added for it, and `usage` also answers `input` and
  `output`.
- `gemini/embed@1` implements `llm/embed@1`: it takes `inputs` (a list, one batch call) beside `text`, and
  `dimensions`; it answers `vectors` beside `vector`, and `usage` always (0 when Gemini does not report it).

Tool use: give `tools` (`{name, description?, inputSchema}`) and, when `stopReason` is `tool_use`, run what `toolCalls` asks for,
append `message` and one `{role: "tool", toolCallId, content}` per call, and ask again. `message` keeps Gemini's thought
signatures, which Gemini 3 and later refuse to miss: append it as it came.

## Connection

`gemini`, provider `gemini`:

- `apiKey`: the Gemini API key. Sent only in the `x-goog-api-key` header, never in the URL (so no log line of a URL
  carries it).
- `apiBase` (optional): the base URL up to `/v1beta`; default `https://generativelanguage.googleapis.com/v1beta`.

```bash
blokctl connection add gemini --name gemini --field apiKey=<key>
```

## Calling twice

A call changes nothing outside itself, so a restarted step asks again: it costs tokens, never a duplicate effect.

## Word by word

On a route whose trigger has a `stream` (BLOK 3.0.0-beta.34), the reply goes out while the model writes it:

```json
{
  "name": "ask",
  "node": "gemini/generate@1",
  "stream": { "data": { "text": "${chunk.text}" }, "event": "text" },
  "inputs": { "model": "${request.body.model}", "messages": [{ "role": "user", "content": "${request.body.question}" }] },
  "connect": { "gemini": "gemini" }
}
```

Each piece is `{ "text": ".." }`. The output is the same as without a stream, so the steps after it do not change. When
nobody listens (a queue, a step with no `stream`) the node makes the plain call. A tool call is only in the output. A
reply that breaks off midway is `upstream_unavailable`, never a short answer, and a caller that leaves stops the model.

## Use it

The nodes share `nodes/v1/gemini/lib/client.ts`: eject `nodes/v1/gemini/` whole. `examples/gemini-sentiment.json` is ejected as `workflows/v1/gemini-sentiment/gemini-sentiment.json`:
`POST /ai/gemini/sentiment` classifies a signed-in caller's text into `{sentiment, confidence}`, rate limited, every
error code given a status.

## Fake and tests

`fake/server.ts` is `generateContent`, `embedContent` and `batchEmbedContents` on `kit/fake-http.ts`: it reads the key only from
`x-goog-api-key` (a wrong one answers 400 `API key not valid`), model `no-such-model` answers 404, model `fake-busy`
answers 429 `RESOURCE_EXHAUSTED` with a `RetryInfo` of `7s`; replies echo the last turn (or a value fitting
`responseJsonSchema`), cut by `maxOutputTokens`. A test scripts 503, 500, blocked prompts, safety stops, thought parts
and dropped connections.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key
```

## Changelog

- 0.4.0 (Plane CAT-90): `gemini/generate@1` writes its reply in pieces on a route with a `stream`. Needs BLOK 3.0.0-beta.34.
- 0.3.0: `gemini/generate@1` takes `tools` and `toolChoice`, and answers `toolCalls` and `message`.
- 0.2.0: the catalog standard v1. Errors are the common codes (`gemini_refused` became `invalid_input`,
  `unauthorized`, `forbidden`, `not_found`, `conflict` or, for a blocked prompt, `provider_rejected`;
  `gemini_rate_limited` became `rate_limited`; `gemini_overloaded` and `gemini_unreachable` became
  `upstream_unavailable`; no answer in time is `timeout`). A connection without `apiKey` fails with `unauthorized`.
  `generate` implements `llm/chat@1` (new `messages`, `system`, `temperature`, `schema`, `stopReason`,
  `usage.input`/`output`); `embed` implements `llm/embed@1` (new `inputs` through `batchEmbedContents`, `dimensions`,
  `vectors`, `usage` always; `text` is no longer required when `inputs` is given). The shared HTTP code moved to
  `nodes/v1/gemini/lib/client.ts`. A `<node>.test.json` beside each contract.
- 0.1.0: `gemini/generate@1`, `gemini/embed@1`.
