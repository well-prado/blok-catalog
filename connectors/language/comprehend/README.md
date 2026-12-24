# comprehend

Read a text's sentiment, the people and places it names, and the personal data in it, with Amazon Comprehend.

| Node | What it does | Effects |
|---|---|---|
| `comprehend/detect-sentiment@1` | Says whether a text is positive, negative, neutral or mixed. `{text, language}` → `{sentiment, scores}` | none |
| `comprehend/detect-entities@1` | Finds the people, places, organizations, dates and amounts a text names. `{text, language}` → `{entities}` | none |
| `comprehend/redact-pii@1` | Finds personal data in a text (names, e-mails, documents, cards) and answers the text without it. `{text, language, minScore?}` → `{text, found}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Amazon Comprehend's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. AWS answers most refusals with HTTP 400 and a type: the type picks the common code.

## Connection

`comprehend`, provider `aws`:

- `region`: The AWS region, e.g. us-east-1 or sa-east-1.
- `accessKeyId`: An IAM access key id allowed comprehend:DetectSentiment, DetectEntities and DetectPiiEntities.
- `secretAccessKey`: Its secret access key (secret).
- `sessionToken`: Optional. The session token of temporary credentials (secret).
- `apiBase`: Optional. Default https://comprehend.<region>.amazonaws.com; the tests point it at the fake.

```bash
blokctl connection add aws --name comprehend --field region=<region> --field accessKeyId=<accessKeyId> --field secretAccessKey=<secretAccessKey>
```

Every request is signed with AWS Signature Version 4 by `lib/sigv4.ts`: `node:crypto` only, no SDK.

## Steps

```json
{ "name": "detectSentiment", "node": "comprehend/detect-sentiment@1", "inputs": { "text": "It never arrived", "language": "en" }, "connect": { "comprehend": "comprehend" } }
```

```json
{ "name": "detectEntities", "node": "comprehend/detect-entities@1", "inputs": { "text": "Ada wrote", "language": "en" }, "connect": { "comprehend": "comprehend" } }
```

```json
{ "name": "redactPii", "node": "comprehend/redact-pii@1", "inputs": { "text": "👋 Hi, ada@example.com!", "language": "en" }, "connect": { "comprehend": "comprehend" } }
```

## Use it

`examples/comprehend-detect-sentiment.json` is ejected as `workflows/v1/comprehend-detect-sentiment/comprehend-detect-sentiment.json`: `POST /comprehend/detect-sentiment` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.aws.amazon.com/comprehend/latest/APIReference/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
