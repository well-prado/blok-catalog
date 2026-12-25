# openai

Chat completions (with JSON-schema structured output), embeddings, speech to text, text to speech, image generation,
editing and understanding, and moderation on OpenAI, over plain `fetch`. Through `apiBase` the same nodes call any OpenAI-compatible provider.

| Node | What it does | Implements | Effects |
|---|---|---|---|
| `openai/chat@1` | `POST /chat/completions`: `{model, system?, messages, temperature?, maxTokens?, jsonSchema? \| schema?, tools?, toolChoice?}` → `{text, json?, toolCalls?, message, refusal?, finishReason, stopReason, usage: {inputTokens, outputTokens, input, output}}` | `llm/chat@1` | `network.read` |
| `openai/embed@1` | `POST /embeddings`: `{model, input: text \| [texts] \| inputs: [texts], dimensions?}` → `{vectors (input order), usage: {inputTokens, input}}` | `llm/embed@1` | `network.read` |
| `openai/transcribe@1` | `POST /audio/transcriptions` (multipart): `{contentBase64 (≤ 5 MB), contentType?, filename?, model? (gpt-transcribe), language?, prompt?, temperature?}` → `{text, segments?: [{start, end, text, speaker?}], language?, durationSeconds?}` | `audio/transcribe@1` | `network.read` |
| `openai/speak@1` | **Deprecated: stops working on 2027-01-06; use `elevenlabs/speak@1`.** `POST /audio/speech`: `{text (≤ 4096), voice, model? (gpt-4o-mini-tts), format? (mp3), instructions?, speed?}` → `{contentBase64 (≤ 5 MB), contentType, characters}` | `speech/synthesize@1` | `network.read` |
| `openai/generate-image@1` | `POST /images/generations`: `{prompt, model? (gpt-image-2.6-sunburst), size?, quality?, n? (1-4), format? (png), background?, compression?}` → `{images: [{contentBase64, contentType, revisedPrompt?}] (≤ 5 MB together), usage?: {inputTokens, outputTokens, totalTokens}}` | | `network.read` |
| `openai/moderate@1` | `POST /moderations`: `{text? and/or imageBase64?, imageContentType?, model? (omni-moderation-latest)}` → `{flagged, categories: [flagged names], scores: {harassment, …, violenceGraphic}}` | | `network.read` |
| `openai/describe-image@1` | Answers a question about images, or reads what is written in them, as text or as JSON of a given shape. `{model, prompt?, images, detail?, maxTokens?, jsonSchema?}` → `{text, json?, finishReason, usage}` |  | `network.read` |
| `openai/edit-image@1` | Changes an image, or makes one out of several, as a prompt says. `{prompt, images, maskBase64?, model?, size?, quality?, format?, background?}` → `{contentBase64, contentType, usage}` |  | `network.read` |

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

```json
{
  "name": "transcribe",
  "node": "openai/transcribe@1",
  "inputs": { "contentBase64": "${request.body.audioBase64}", "contentType": "audio/ogg", "language": "pt" },
  "connect": { "openai": "openai" }
}
```

```json
{
  "name": "reply",
  "node": "openai/speak@1",
  "inputs": { "text": "${answer.text}", "voice": "marin", "format": "opus", "instructions": "Warm and calm." },
  "connect": { "openai": "openai" }
}
```

```json
{
  "name": "draw",
  "node": "openai/generate-image@1",
  "inputs": { "prompt": "${request.body.prompt}", "size": "1024x1024", "quality": "low", "format": "jpeg" },
  "connect": { "openai": "openai" }
}
```

```json
{
  "name": "check",
  "node": "openai/moderate@1",
  "inputs": { "text": "${request.body.comment}" },
  "connect": { "openai": "openai" }
}
```

For chat and embed the app always names `model`; there is no default. `maxTokens` is sent as `max_completion_tokens`. With `jsonSchema`
the call asks for strict structured output (`response_format: json_schema`, `strict: true`), so the schema must keep
OpenAI's strict subset: every property in `required`, `additionalProperties: false`. `json` is the reply parsed, present
when the reply is whole JSON.

Media nodes:

- `transcribe` sends the audio as a file named after its `contentType` (`audio/ogg` → `audio.ogg`; OpenAI reads the
  format from the extension), or as `filename`. `gpt-transcribe` (the default) and the `gpt-4o-*-transcribe` models
  answer the text (and the language, for `gpt-transcribe`); `whisper-1` answers `segments`, `language` and
  `durationSeconds` (asked as `verbose_json`); `gpt-4o-transcribe-diarize` answers segments with a `speaker` (A, B…).
  `language` `pt-BR` is sent as `pt`. Audio is taken as `contentBase64` only, not a `url` (OpenAI does not fetch one).
- `speak` answers `opus` as `audio/ogg` (a WhatsApp voice note). A voice id starting with `voice_` is sent as a custom
  voice. Audio over 5 MB is refused (`invalid_input`) as soon as it passes 5 MB.
- `generate-image` answers base64 (GPT image models never answer a URL; a `dall-e-*` model is asked for `b64_json`).
  The images together are at most 5 MB, the catalog's cap on a file: more is `invalid_input` (ask for `jpeg` or `webp`,
  a lower `compression`, a smaller `size` or fewer images). A prompt OpenAI's safety system refuses is `invalid_input`
  with its words (`moderation_blocked`).
- `moderate` names categories in camelCase so a workflow reads them (`${check.scores.selfHarmIntent}`):
  `harassment`, `harassmentThreatening`, `hate`, `hateThreatening`, `illicit`, `illicitViolent`, `selfHarm`,
  `selfHarmInstructions`, `selfHarmIntent`, `sexual`, `sexualMinors`, `violence`, `violenceGraphic`. `scores` holds the
  ones the model gave; several results are merged (the highest score, flagged if any is).

OpenAI shuts down `whisper-1` and the `gpt-4o-*-transcribe` models on 2027-02-26, and `tts-1`, `tts-1-hd` and
`gpt-4o-mini-tts` on 2027-01-06 (its replacement is the Realtime API, which `speak` does not call): until a successor
is on `/audio/speech`, `speak` works only on OpenAI-compatible providers through `apiBase` after that date.
`openai/speak@1` is therefore deprecated: a new app reads text aloud with `elevenlabs/speak@1`, which implements the
same `speech/synthesize@1`, so a step only changes its `node` and connection. OpenAI names no successor on
`/audio/speech` (its replacement is the Realtime API over a WebSocket); a `speak@2` on it would come only if that changes.

Answers, not errors: a reply cut by `maxTokens` comes back with `finishReason: "length"` (and no `json`); a model that
declines comes back with `refusal` set and `text` empty.

## Word by word

On a route whose trigger has a `stream` (BLOK 3.0.0-beta.34), the reply goes out while the model writes it:

```json
{
  "name": "ask",
  "node": "openai/chat@1",
  "stream": { "data": { "text": "${chunk.text}" }, "event": "text" },
  "inputs": { "model": "gpt-6-luna", "messages": [{ "role": "user", "content": "${request.body.question}" }] },
  "connect": { "openai": "openai" }
}
```

Each piece is `{ "text": ".." }`. The output is the same as without a stream (text, tool calls, json, usage), so the
steps after it do not change. When nobody listens (a queue, a step with no `stream`) the node makes the plain call. A
tool call or a refusal is only in the output. A reply that breaks off midway is `upstream_unavailable`, never a short
answer, and a caller that leaves stops the model.

## Errors

The common codes of the catalog standard (`STANDARD.md`), the same for every node:

| Code | When | Retryable |
|---|---|---|
| `invalid_input` | 400 and other 4xx: a bad request, a content policy refusal of the request, an empty list; or, before any request, neither `input` nor `inputs` (embed), audio or an image that is not base64 or over 5 MB, a bad voice, format, size or `n`, neither text nor image (moderate); or an answer over 5 MB (speak, generate-image) | no |
| `unauthorized` | 401: a wrong key (the message never carries the key, not even OpenAI's masked echo), or no `apiKey` on the connection | no |
| `forbidden` | 403: the key may not use this model or region | no |
| `not_found` | 404: an unknown model | no |
| `conflict` | 409 | no |
| `quota_exceeded` | a 429 for an exhausted quota, credit or spend limit, since waiting does not help | no |
| `rate_limited` | a 429 rate limit; the message carries OpenAI's `retry-after` | yes |
| `upstream_unavailable` | 503 overloaded, 408, any 5xx, a dropped connection, nothing listening | yes |
| `timeout` | no answer in time (300 s for chat, transcribe and generate-image, 120 s for embed and speak, 60 s for moderate) | no |

Each thrown error also carries `retryable: true | false`, as the contract's `retryable` says.

## Family interfaces

- `openai/chat@1` implements `llm/chat@1`: `system` (sent as a first system message), `schema` (the same as
  `jsonSchema`) and `stopReason` (the same as `finishReason`) were added for it, and `usage` also answers `input` and
  `output`.
  With `tools` (`{name, description?, inputSchema, strict?}`), a reply that asks for one has `stopReason` `tool_use` and
  `toolCalls`: append `message` and one `{role: "tool", toolCallId, content}` per call to `messages`, and ask again.
- `openai/embed@1` implements `llm/embed@1`: it takes `inputs` (a list) beside `input`, and `dimensions`, and `usage`
  also answers `input`.

- `openai/transcribe@1` implements `audio/transcribe@1`: it takes `contentBase64`, `contentType` and `language`, not
  `url`; it also takes `filename`, `model`, `prompt`, `temperature`, and segments may carry a `speaker`, and it
  answers `language` and `durationSeconds` when the model says them.
- `openai/speak@1` implements `speech/synthesize@1`: it also takes `format`, `instructions` and `speed` and answers
  `characters`, as `elevenlabs/speak@1` does.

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

A call changes nothing outside itself, so a restarted step asks again: it costs tokens (or another transcription,
synthesis or set of images), never a duplicate effect.
No idempotency key is sent.

## Use it

The nodes share `nodes/v1/openai/lib/client.ts`: eject `nodes/v1/openai/` whole.
`examples/openai-ask.json` is ejected as `workflows/v1/openai-ask/openai-ask.json`: `POST /ai/openai/ask` for a
signed-in caller, rate limited, every error code given a status. Change its `model` to one your account serves.
`examples/openai-ask-stream.json` (`POST /ai/openai/ask/stream`) answers the same question word by word.
`examples/openai-transcribe.json` (`POST /ai/openai/transcribe`, `{audioBase64}` of an ogg voice note) and
`examples/openai-moderate.json` (`POST /ai/openai/moderate`, `{text}` → `{flagged, categories}`) work the same way.

## Fake and tests

`fake/server.ts` is Chat Completions, Embeddings, Audio (transcriptions and speech), Image generations and Moderations
on `kit/fake-http.ts`: a wrong key answers 401, model
`no-such-model` answers 404, model `fake-busy` answers 429 with `retry-after: 7`; replies echo the last message (or a
value fitting the `json_schema`), and `max_completion_tokens` cuts them. Transcriptions answer `json`, `verbose_json` or `diarized_json` as asked and refuse an
unknown file extension; speech answers text standing for the audio (`FAKE-<format>-<voice>:<text>`) and refuses an
unknown voice; images answer `n` base64 images, and refuse `REFUSED_PROMPT` as `moderation_blocked`; moderation flags
`HARMFUL`. A test scripts 503, 500, quota errors, refusals and dropped connections; `tests/client.test.ts` checks the
timeout path the nodes share.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key
```

## More steps

```json
{ "name": "describeImage", "node": "openai/describe-image@1", "inputs": { "model": "gpt-6-mini", "prompt": "What does it say?", "images": [ { "contentBase64": "iVBORw0KGgo=" }, { "url": "https://example.com/a.png" } ], "detail": "high" }, "connect": { "openai": "openai" } }
```

```json
{ "name": "editImage", "node": "openai/edit-image@1", "inputs": { "prompt": "Make it blue", "images": [ { "contentBase64": "iVBORw0KGgo=" } ], "format": "webp" }, "connect": { "openai": "openai" } }
```

## Changelog

- 0.6.0 (Plane CAT-89): `openai/chat@1` writes its reply in pieces on a route with a `stream`. Needs BLOK 3.0.0-beta.34.
- 0.5.0: `openai/chat@1` takes `tools` and `toolChoice`, and answers `toolCalls` and `message`.
- 0.4.0: `openai/describe-image@1` and `openai/edit-image@1`. `generate-image` now uses `gpt-image-2.6-sunburst` when no model is given: OpenAI turns `gpt-image-2` off on February 10, 2027.
- 0.3.1 (Plane CAT-32): `openai/speak@1` deprecated. OpenAI shuts down `tts-1`, `tts-1-hd` and `gpt-4o-mini-tts`
  on 2027-01-06 with no successor on `/audio/speech`; use `elevenlabs/speak@1` (same `speech/synthesize@1`).
- 0.3.0 (Plane CAT-19): media nodes. `openai/transcribe@1` (implements `audio/transcribe@1`), `openai/speak@1`
  (implements `speech/synthesize@1`), `openai/generate-image@1` and `openai/moderate@1`. `lib/client.ts` also sends
  multipart and reads binary answers, each capped at 5 MB. `chat` and `embed` import `../lib/client.ts` with its
  extension: without it an app's Node.js worker could not load them (`ERR_MODULE_NOT_FOUND`).

- 0.2.0: the catalog standard v1. Errors are the common codes (`openai_refused` became `invalid_input`,
  `unauthorized`, `forbidden`, `not_found`, `conflict` or `quota_exceeded`; `openai_rate_limited` became
  `rate_limited`; `openai_overloaded` and `openai_unreachable` became `upstream_unavailable`; no answer in time is
  `timeout`). A connection without `apiKey` fails with `unauthorized`. `chat` implements `llm/chat@1` (new `system`,
  `schema`, `stopReason`, `usage.input`/`output`); `embed` implements `llm/embed@1` (new `inputs`, `dimensions`,
  `usage.input`; `input` is no longer required when `inputs` is given). The shared HTTP code moved to
  `nodes/v1/openai/lib/client.ts`. A `<node>.test.json` beside each contract.
- 0.1.0: `openai/chat@1`, `openai/embed@1`.
