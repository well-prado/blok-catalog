# elevenlabs

Turns text into speech with ElevenLabs text-to-speech: an answer read aloud, e.g. a WhatsApp voice reply.

| Node | Implements | What it does | Errors | Effects |
|---|---|---|---|---|
| `elevenlabs/speak@1` | `speech/synthesize@1` | `POST /v1/text-to-speech/:voice`: `{text, voice, model? (eleven_multilingual_v2), outputFormat? (mp3_44100_128), languageCode?, voiceSettings?{stability, similarityBoost, style, speed, useSpeakerBoost}}` → `{contentBase64, contentType, characters}` | `invalid_input` (a voice that is not an id, a bad outputFormat, a 400/422, audio over 5 MB), `unauthorized` (no `apiKey`, 401), `forbidden` (403), `not_found` (unknown voice, 404), `quota_exceeded` (ElevenLabs' 401 `quota_exceeded`, 402), `rate_limited` (429), `upstream_unavailable` (5xx, a dropped connection, nothing listening), `timeout` (no answer in 60 s) | `elevenlabs.synthesize` |

- The audio comes back as `contentBase64`, at most 5 MB: the node stops reading past 5 MB and fails `invalid_input`
  (send shorter text or a lower-bitrate `outputFormat`). ElevenLabs has already billed that synthesis.
- `contentType` is the response's audio type, else the one `outputFormat`'s codec means (`mp3` audio/mpeg, `opus`
  audio/ogg, `wav` audio/wav, `pcm` audio/pcm, `ulaw` audio/basic, `alaw` audio/alaw). For a WhatsApp voice note use
  `opus_48000_64`.
- `characters` is ElevenLabs' `character-cost` header when it sends one, else the text's length.
- `speech/synthesize@1`'s `storageKey` output is not offered: store `contentBase64` yourself (e.g. `@blok/storage`).

## Retries

It sends no message and changes nothing: the paid call is its only effect. `rate_limited`, `upstream_unavailable` and
`timeout` are retryable; a retry only costs another synthesis.

## Connection

`elevenlabs`, provider `elevenlabs`:

- `apiKey`: an ElevenLabs API key. It travels only in the `xi-api-key` header and never in an error.
- `apiBase` (optional): default `https://api.elevenlabs.io` (or a data-residency base), or the fake.

```bash
blokctl connection add elevenlabs --name elevenlabs --field apiKey=<key>
```

## Use it

`examples/elevenlabs-speak.json` is ejected as `workflows/v1/elevenlabs-speak/elevenlabs-speak.json`: `POST
/ai/elevenlabs/speak` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is `POST /v1/text-to-speech/:voice` on `kit/fake-http.ts`: a wrong key answers 401
`invalid_api_key`, an unknown voice 404 `voice_not_found`, the text `over quota` 401 `quota_exceeded`, a long fixed
text 5 MB + 1 byte of audio, otherwise `FAKE-<format>:<text>` as the audio; a test scripts 402, 403, 422, 429, 5xx or
a dropped connection. The 60 s timeout is not exercised (the kit cannot hold an answer that long).

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, key and voice id
```

## Example step

From `examples/elevenlabs-speak.json`:

```json
{
  "name": "speak",
  "node": "elevenlabs/speak@1",
  "inputs": {
    "text": "${request.body.text}",
    "voice": "21m00Tcm4TlvDq8Ikwm7",
    "model": "eleven_multilingual_v2",
    "outputFormat": "opus_48000_64"
  },
  "connect": {
    "elevenlabs": "elevenlabs"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `elevenlabs/speak@1` (Plane CAT-19).
