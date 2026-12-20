# deepgram

Transcribes recorded audio (a WhatsApp voice note, a call, a meeting) to text with Deepgram's pre-recorded
speech-to-text API.

| Node | Implements | What it does | Errors | Effects |
|---|---|---|---|---|
| `deepgram/transcribe@1` | `audio/transcribe@1` | `POST /v1/listen`: `{contentBase64 \| audioBase64 \| url, contentType?, model? (nova-3), language?, diarize?, smartFormat? (true)}` → `{text, segments?[{start, end, text, speaker?}], durationSeconds}` | `invalid_input` (no audio, both bytes and a url, not base64, over 5 MB, a 400/413/422 such as a url Deepgram cannot fetch), `unauthorized` (no `apiKey`, 401), `forbidden` (403: the project has no access to the model), `not_found` (404), `quota_exceeded` (402: out of credits), `rate_limited` (429), `upstream_unavailable` (5xx, a dropped connection, nothing listening, an answer without a transcript), `timeout` (no answer in 120 s) | `deepgram.transcribe` |

- Audio as bytes: `contentBase64` (or `audioBase64`, the interface's name for it), at most 5 MB decoded, with its
  `contentType` (`audio/ogg` for WhatsApp voice notes; absent, `audio/*` and Deepgram detects it). Larger audio: put
  it somewhere public and give `url`; Deepgram fetches it itself.
- `segments` are Deepgram's utterances (always requested); `speaker` is there only with `diarize: true`.
- `audio/transcribe@1`'s `audio` (a storageKey) is not taken: the node does not read the app's storage. Read the
  object first (e.g. `@blok/storage`) and pass its bytes as `contentBase64`, or give a signed `url`.

## Retries

It sends no message and changes nothing: the paid call is its only effect. `rate_limited`, `upstream_unavailable` and
`timeout` are retryable; a retry only costs another transcription.

## Connection

`deepgram`, provider `deepgram`:

- `apiKey`: a Deepgram API key. It travels only in the `Authorization: Token …` header and never in an error.
- `apiBase` (optional): default `https://api.deepgram.com` (`https://api.eu.deepgram.com` for the EU endpoint), or the fake.

```bash
blokctl connection add deepgram --name deepgram --field apiKey=<key>
```

## Use it

`examples/deepgram-transcribe.json` is ejected as `workflows/v1/deepgram-transcribe/deepgram-transcribe.json`: `POST
/ai/deepgram/transcribe` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is `POST /v1/listen` on `kit/fake-http.ts`: a wrong key answers 401 `INVALID_AUTH`, a url ending
`missing.ogg` answers 400 `REMOTE_CONTENT_ERROR`, otherwise a fixed transcript with two utterances (speaker 1 on the
second only with `diarize=true`); a test scripts 402, 403, 404, 413, 429, 5xx or a dropped connection. The 120 s
timeout is not exercised (the kit cannot hold an answer that long).

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key, to bind as apiBase and apiKey
```

## Example step

From `examples/deepgram-transcribe.json`:

```json
{
  "name": "transcribe",
  "node": "deepgram/transcribe@1",
  "inputs": {
    "contentBase64": "${request.body.audioBase64}",
    "contentType": "${request.body.contentType}",
    "language": "pt-BR"
  },
  "connect": {
    "deepgram": "deepgram"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `deepgram/transcribe@1` (Plane CAT-19).
