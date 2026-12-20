# sns

Sends SMS through [Amazon SNS](https://docs.aws.amazon.com/sns/latest/api/API_Publish.html): the Query API's
`Action=Publish` with `PhoneNumber`, `POST https://sns.<region>.amazonaws.com/`, signed with AWS Signature Version 4
written by hand on `node:crypto` (`nodes/v1/sns/send-sms/sigv4.ts`): no AWS SDK.

| Node | Implements | What it does | Effects |
|---|---|---|---|
| `sns/send-sms@1` | `sms/send@1` | `{to (E.164), text, sender?, smsType?, originationNumber?}` → `{status: "sent", provider: "sns", to, id}` | `sns.send` |

`sender`, `smsType` (`Transactional` / `Promotional`) and `originationNumber` go as the `AWS.SNS.SMS.SenderID`,
`AWS.SNS.SMS.SMSType` and `AWS.MM.SMS.OriginationNumber` message attributes. `id` is SNS's `MessageId`.

Errors, from SNS's XML `<Error><Code>`: `Throttling`/`Throttled`/`KMSThrottling` → `rate_limited`;
`InvalidClientTokenId`, `SignatureDoesNotMatch`, `ExpiredToken`, `IncompleteSignature`, `MissingAuthenticationToken`
→ `unauthorized`; `AuthorizationError`, `AccessDenied`, `OptInRequired` → `forbidden`; `InvalidParameter`,
`InvalidParameterValue`, `ValidationError`, `MissingParameter` → `invalid_input`; any other code by HTTP status (404
`not_found`, other 4xx `provider_rejected`, 5xx `upstream_unavailable`). No answer is `upstream_unavailable`, or
`timeout` after 10 s (not retryable). A number not in E.164 is `invalid_input` and missing credentials or region are
`unauthorized`, both before anything is sent. `rate_limited` and `upstream_unavailable` are retryable.

## Connection

`sns`, provider `aws`:

- `accessKeyId`, `secretAccessKey`: an IAM key allowed `sns:Publish`. The secret only derives the signing key; it is
  never sent and never in an error.
- `sessionToken` (optional): for temporary credentials (STS, an assumed role); sent and signed as `x-amz-security-token`.
- `region`: e.g. `us-east-1`, `sa-east-1`; SMS must be enabled there (and out of the SMS sandbox for any number).
- `apiBase` (optional): default `https://sns.<region>.amazonaws.com`; the tests point it at the fake.

```bash
blokctl connection add sns --name sns --field accessKeyId=<id> --field secretAccessKey=<secret> --field region=us-east-1
```

## Sending twice

SNS takes no idempotency key for an SMS publish (deduplication ids are for FIFO topics only). The node sends only
when `ctx.stepStarts` is 1 (or null outside a run). A step that has started before sends nothing and answers
`{"status": "maybe_sent", "provider": "sns", "to", "id": "<step key>"}` (SNS gave no MessageId).

## Use it

`examples/sns-send-sms.json`: `POST /sns/sms` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`tests/sigv4.test.ts` checks the signer against AWS's published vectors (the IAM `ListUsers` example of the SigV4
guide, and `get-vanilla` and `post-x-www-form-urlencoded` of the SigV4 test suite) and that the body, secret, region,
date, host, header order and query order are signed as AWS does. `fake/server.ts` is SNS's `Publish`: it signs each
request again with its own secret and answers `SignatureDoesNotMatch` (403) when the signatures differ, and SNS's XML
otherwise. `fake.failNext(status, code)` scripts any SNS error; `fake.script` a bare 429, a 5xx or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its apiBase and credentials
```

## Example step

From `examples/sns-send-sms.json`:

```json
{
  "name": "sms",
  "node": "sns/send-sms@1",
  "inputs": {
    "to": "${request.body.to}",
    "text": "${request.body.text}",
    "sender": "${request.body.sender}"
  },
  "connect": {
    "sns": "sns"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `sns/send-sms@1` (Plane CAT-20).
