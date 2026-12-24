# assemblyai

Speech to text with AssemblyAI: transcribe audio and video files, tell the speakers apart, make subtitles, and hear by webhook when it is ready.

| Node | What it does | Effects |
|---|---|---|
| `assemblyai/upload-file@1` | Gives AssemblyAI a file that has no public address; its answer goes to start-transcription. `{contentBase64}` → `{audioUrl}` | `assemblyai.upload` |
| `assemblyai/start-transcription@1` | Starts the transcription of a file; get-transcript answers its text. `{audioUrl, language?, speakers?, speakersExpected?, models?, keyterms?, webhookUrl?, more?}` → `{status, transcriptId?}` | `assemblyai.transcribe` |
| `assemblyai/get-transcript@1` | Reads a transcription: how it goes, and once it ends its text and who said what. `{transcriptId}` → `{state, text, language, seconds, confidence, utterances, error}` | none |
| `assemblyai/get-subtitles@1` | Answers a finished transcription as subtitles. `{transcriptId, format, charsPerCaption?}` → `{subtitles}` | none |
| `assemblyai/delete-transcript@1` | Deletes a transcription's text and audio from AssemblyAI. `{transcriptId}` → `{deleted}` | `assemblyai.delete` |
| `assemblyai/verify-webhook@1` | Checks that a webhook carries the connection's webhookSecret and answers which transcription ended. `{secret, body}` → `{transcriptId, state}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in AssemblyAI's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`assemblyai`, provider `assemblyai`:

- `apiKey`: An API key (secret), from the dashboard's API Keys page.
- `webhookSecret`: Words you choose (secret): start-transcription has AssemblyAI send them with the webhook, and verify-webhook checks them.
- `apiBase`: Optional. https://api.eu.assemblyai.com keeps the data in the EU; default https://api.assemblyai.com.

```bash
blokctl connection add assemblyai --name assemblyai --field apiKey=<apiKey>
```

A transcription takes from seconds to minutes: start it, then wait for the webhook, or ask get-transcript again later. AssemblyAI bills by the
hour of audio.

## Writing twice

AssemblyAI takes no idempotency key. So `start-transcription` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_started"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "uploadFile", "node": "assemblyai/upload-file@1", "inputs": { "contentBase64": "b2k=" }, "connect": { "assemblyai": "assemblyai" } }
```

```json
{ "name": "startTranscription", "node": "assemblyai/start-transcription@1", "inputs": { "audioUrl": "https://example.com/a.mp3", "language": "pt", "speakersExpected": 2, "webhookUrl": "https://app.example.com/assemblyai" }, "connect": { "assemblyai": "assemblyai" } }
```

```json
{ "name": "getTranscript", "node": "assemblyai/get-transcript@1", "inputs": { "transcriptId": "t1" }, "connect": { "assemblyai": "assemblyai" } }
```

```json
{ "name": "getSubtitles", "node": "assemblyai/get-subtitles@1", "inputs": { "transcriptId": "t1", "format": "srt", "charsPerCaption": 32 }, "connect": { "assemblyai": "assemblyai" } }
```

```json
{ "name": "deleteTranscript", "node": "assemblyai/delete-transcript@1", "inputs": { "transcriptId": "t1" }, "connect": { "assemblyai": "assemblyai" } }
```

```json
{ "name": "verifyWebhook", "node": "assemblyai/verify-webhook@1", "inputs": { "secret": "${request.headers.x-webhook-secret}", "body": "${request.rawBody}" }, "connect": { "assemblyai": "assemblyai" } }
```

## Use it

`examples/assemblyai-upload-file.json` is ejected as `workflows/v1/assemblyai-upload-file/assemblyai-upload-file.json`: `POST /assemblyai/upload-file` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://www.assemblyai.com/docs/pre-recorded-audio) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
