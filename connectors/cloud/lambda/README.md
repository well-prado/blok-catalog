# lambda

Call AWS Lambda functions, waiting for their answer or not.

| Node | What it does | Effects |
|---|---|---|
| `lambda/invoke@1` | Calls a function and answers what it returned. `{function, payload?, qualifier?, background?, repeatable?}` → `{status, result?}` | `lambda.invoke` |

Errors are the catalog's common codes (STANDARD.md), the message in AWS Lambda's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. AWS answers most refusals with HTTP 400 and a type: the type picks the common code.

## Connection

`lambda`, provider `aws`:

- `region`: The AWS region, e.g. us-east-1 or sa-east-1.
- `accessKeyId`: An IAM access key id allowed lambda:InvokeFunction.
- `secretAccessKey`: Its secret access key (secret).
- `sessionToken`: Optional. The session token of temporary credentials (secret).
- `apiBase`: Optional. Default https://lambda.<region>.amazonaws.com; the tests point it at the fake.

```bash
blokctl connection add aws --name lambda --field region=<region> --field accessKeyId=<accessKeyId> --field secretAccessKey=<secretAccessKey>
```

Every request is signed with AWS Signature Version 4 by `lib/sigv4.ts`: `node:crypto` only, no SDK.

## Steps

```json
{ "name": "invoke", "node": "lambda/invoke@1", "inputs": { "function": "resize", "payload": { "width": 100 } }, "connect": { "lambda": "lambda" } }
```

## Use it

`examples/lambda-invoke.json` is ejected as `workflows/v1/lambda-invoke/lambda-invoke.json`: `POST /lambda/invoke` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.aws.amazon.com/lambda/latest/api/API_Invoke.html) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
