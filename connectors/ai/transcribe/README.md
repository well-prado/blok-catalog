# transcribe

Turn long audio and video files in S3 into text with Amazon Transcribe.

| Node | What it does | Effects |
|---|---|---|
| `transcribe/start-transcription@1` | Starts to transcribe a file; a name that was used is a conflict. `{name, mediaUri, language?, speakers?, outputBucket?, subtitles?}` → `{name, state}` | `transcribe.job` |
| `transcribe/get-transcription@1` | Reads how a job is and, when it ended, where its text is. `{name}` → `{state, language, transcriptUrl, subtitleUrls, failure}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Amazon Transcribe's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. AWS answers most refusals with HTTP 400 and a type: the type picks the common code.

## Connection

`transcribe`, provider `aws`:

- `region`: The AWS region, e.g. us-east-1 or sa-east-1.
- `accessKeyId`: An IAM access key id allowed transcribe:StartTranscriptionJob, transcribe:GetTranscriptionJob, and to read the file in S3.
- `secretAccessKey`: Its secret access key (secret).
- `sessionToken`: Optional. The session token of temporary credentials (secret).
- `apiBase`: Optional. Default https://transcribe.<region>.amazonaws.com; the tests point it at the fake.

```bash
blokctl connection add aws --name transcribe --field region=<region> --field accessKeyId=<accessKeyId> --field secretAccessKey=<secretAccessKey>
```

A job takes minutes: start it, then ask for it again (a `wait` between two tries, or an EventBridge rule) until it is `completed`.

Every request is signed with AWS Signature Version 4 by `lib/sigv4.ts`: `node:crypto` only, no SDK.

## Steps

```json
{ "name": "startTranscription", "node": "transcribe/start-transcription@1", "inputs": { "name": "call-1", "mediaUri": "s3://calls/1.mp3", "language": "pt-BR" }, "connect": { "transcribe": "transcribe" } }
```

```json
{ "name": "getTranscription", "node": "transcribe/get-transcription@1", "inputs": { "name": "call-1" }, "connect": { "transcribe": "transcribe" } }
```

## Use it

`examples/transcribe-start-transcription.json` is ejected as `workflows/v1/transcribe-start-transcription/transcribe-start-transcription.json`: `POST /transcribe/start-transcription` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.aws.amazon.com/transcribe/latest/APIReference/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
