# gemini

Generates text or JSON-schema structured output, and embeds text, with Google's Gemini API, over plain `fetch`.

| Node | What it does | Effects |
|---|---|---|
| `gemini/generate@1` | `models/{model}:generateContent`: `{model, prompt \| contents, systemInstruction?, maxTokens?, jsonSchema?}` → `{text, json?, finishReason, usage: {inputTokens, outputTokens}}` | `network` |
| `gemini/embed@1` | `models/{model}:embedContent`: `{model, text}` → `{vector, usage?: {inputTokens}}` | `network` |

The app always names `model` (e.g. `gemini-3.8-flash`, `gemini-embedding-001`); there is no default. Give `prompt` for
one user turn, or `contents` in the API's shape for a conversation (`contents` wins). With `jsonSchema` the call sets
`responseMimeType: application/json` and `responseJsonSchema`, and `json` is the reply parsed, present when the reply
is whole JSON. Thought parts stay out of `text`; thinking tokens count in `outputTokens`, as they are billed.

Answers, not errors: a reply cut by `maxTokens` comes back with `finishReason: "MAX_TOKENS"` (and no `json`); a reply
stopped for safety comes back with that `finishReason`. A prompt Gemini blocks outright (no candidate at all) is
`gemini_refused`, with the block reason.

## Errors

| Code | When | Retryable |
|---|---|---|
| `gemini_refused` | a 4xx: bad request, invalid key (Gemini answers 400), unknown model, no prompt or contents, a blocked prompt | no |
| `gemini_rate_limited` | a 429; the message carries Gemini's retry delay | yes |
| `gemini_overloaded` | 503 (`The model is overloaded`) | yes |
| `gemini_unreachable` | no answer, a dropped connection, a timeout, 408, any other 5xx | yes |

Each thrown error also carries `retryable: true | false`. The BLOK worker passes only `code` and `message` today, so
the flag is for a caller that reads the error object, and the column above is the rule. No message carries the key.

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

## Use it

`examples/gemini-sentiment.json` is ejected as `workflows/v1/gemini-sentiment/gemini-sentiment.json`:
`POST /ai/gemini/sentiment` classifies a signed-in caller's text into `{sentiment, confidence}`, rate limited, every
error code given a status.

## Fake and tests

`fake/server.ts` is `generateContent` and `embedContent` on `kit/fake-http.ts`: it reads the key only from
`x-goog-api-key` (a wrong one answers 400 `API key not valid`), model `no-such-model` answers 404, model `fake-busy`
answers 429 `RESOURCE_EXHAUSTED` with a `RetryInfo` of `7s`; replies echo the last turn (or a value fitting
`responseJsonSchema`), cut by `maxOutputTokens`. A test scripts 503, 500, blocked prompts, safety stops, thought parts
and dropped connections.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key
```
