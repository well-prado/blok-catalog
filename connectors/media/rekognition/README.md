# rekognition

Say what a picture shows, whether it is fit to publish, and whether two pictures show the same face, with Amazon Rekognition.

| Node | What it does | Effects |
|---|---|---|
| `rekognition/detect-labels@1` | Says what a picture shows. `{contentBase64?, s3?, maxLabels?, minConfidence?}` → `{labels}` | none |
| `rekognition/moderate-image@1` | Finds what makes a picture unfit to publish: nudity, violence, drugs, hate. `{contentBase64?, s3?, minConfidence?}` → `{flagged, labels}` | none |
| `rekognition/compare-faces@1` | Compares the largest face of one picture with the faces of another. `{source, target, minSimilarity?}` → `{matches, otherFaces}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Amazon Rekognition's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. AWS answers most refusals with HTTP 400 and a type: the type picks the common code.

## Connection

`rekognition`, provider `aws`:

- `region`: The AWS region, e.g. us-east-1 or sa-east-1.
- `accessKeyId`: An IAM access key id allowed rekognition:DetectLabels, DetectModerationLabels and CompareFaces.
- `secretAccessKey`: Its secret access key (secret).
- `sessionToken`: Optional. The session token of temporary credentials (secret).
- `apiBase`: Optional. Default https://rekognition.<region>.amazonaws.com; the tests point it at the fake.

```bash
blokctl connection add aws --name rekognition --field region=<region> --field accessKeyId=<accessKeyId> --field secretAccessKey=<secretAccessKey>
```

Pictures are JPEG or PNG. Whether two faces match is a guess with a score: have a person look before it decides anything about somebody.

Every request is signed with AWS Signature Version 4 by `lib/sigv4.ts`: `node:crypto` only, no SDK.

## Steps

```json
{ "name": "detectLabels", "node": "rekognition/detect-labels@1", "inputs": { "contentBase64": "b2k=" }, "connect": { "rekognition": "rekognition" } }
```

```json
{ "name": "moderateImage", "node": "rekognition/moderate-image@1", "inputs": { "s3": { "bucket": "b", "key": "a.png" }, "minConfidence": 80 }, "connect": { "rekognition": "rekognition" } }
```

```json
{ "name": "compareFaces", "node": "rekognition/compare-faces@1", "inputs": { "source": { "contentBase64": "b2k=" }, "target": { "contentBase64": "b2k=" } }, "connect": { "rekognition": "rekognition" } }
```

## Use it

`examples/rekognition-detect-labels.json` is ejected as `workflows/v1/rekognition-detect-labels/rekognition-detect-labels.json`: `POST /rekognition/detect-labels` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.aws.amazon.com/rekognition/latest/APIReference/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
