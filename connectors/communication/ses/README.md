# ses

Sends transactional e-mail through Amazon SES v2 (`SendEmail`, `POST /v2/email/outbound-emails`). The request is
signed with AWS Signature Version 4 in `nodes/v1/ses/lib/sigv4.ts` (node:crypto, no AWS SDK; checked against AWS's
published SigV4 test vectors).

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `ses/send-email@1` | `POST /v2/email/outbound-emails` with a `Simple` message (subject, text/html, attachments), `EmailTags` from `tags`, optional `configurationSetName` → `{status, id: MessageId, provider}` | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `provider_rejected`, `quota_exceeded`, `rate_limited`, `upstream_unavailable`, `timeout` | `email.send` |

`ses/send-email@1` implements the family interface `email/send@1` (`interfaces/email/send@1.json`): input `to[]`,
`from`, `subject`, `html?`, `text?` (give one or both), `replyTo?`, `cc?`, `bcc?`, `attachments?`, `headers?`, `tags?`, `configurationSetName?`;
output `{status, id, provider}` with `status` `sent` or `maybe_sent` and `provider` `"ses"`. A workflow can switch
between SES, Postmark, SendGrid, Mailgun and other `email/send@1` providers by changing only the node id and the
connection.

## Connection

`ses`, provider `aws-ses`:

- `accessKeyId`, `secretAccessKey`: an IAM key allowed `ses:SendEmail` on the sending identity. The secret only signs
  the request; it is never sent and never appears in an error.
- `region`: the SES region where the identity is verified (`us-east-1`, `sa-east-1`, ...).
- `sessionToken` (optional): for temporary credentials (STS, an assumed role); sent as `X-Amz-Security-Token`.
- `apiBase` (optional): another base URL, or the fake. Default `https://email.<region>.amazonaws.com`.

```bash
blokctl connection add aws-ses --name ses --field accessKeyId=<key id> --field secretAccessKey=<secret> --field region=us-east-1
```

## Example step

```json
{
  "name": "welcome",
  "node": "ses/send-email@1",
  "inputs": {
    "from": "App <hello@example.com>",
    "to": [
      "${signup.email}"
    ],
    "subject": "Welcome",
    "html": "<p>Welcome aboard</p>",
    "text": "Welcome aboard",
    "tags": {
      "flow": "welcome"
    },
    "configurationSetName": "transactional"
  },
  "connect": {
    "ses": "ses"
  }
}
```

## Errors

SES names its error in the `x-amzn-ErrorType` header; the message is SES's own.

| SES | code |
|---|---|
| `UnrecognizedClientException`, `InvalidSignatureException`, `ExpiredToken...`, a missing key in the connection | `unauthorized` |
| `AccessDeniedException` (403) | `forbidden` |
| `MessageRejected` (unverified sender, suppressed recipient), `MailFromDomainNotVerifiedException`, `AccountSuspendedException`, `SendingPausedException` | `provider_rejected` |
| `LimitExceededException` (the account's sending quota) | `quota_exceeded` |
| `NotFoundException` (a configuration set that does not exist) | `not_found` |
| `BadRequestException`, any other 4xx | `invalid_input` |
| 429 `TooManyRequestsException` | `rate_limited` |
| 5xx, no connection | `upstream_unavailable` |

## Sending twice

SES takes no idempotency key (no header or field that makes a repeated request send once), so the node cannot
let a retry send again. It sends only on the step's first start (`ctx.stepStarts` 1, or null outside a run). When the
step started before (a durable run retried it after `rate_limited` or `upstream_unavailable`, or replayed it after a
crash), it sends nothing and answers `{"status": "maybe_sent", "id": "", "provider": "ses"}`: the first start may or
may not have sent the e-mail, and the workflow decides (look it up in SES's logs or events, or alert someone).
`timeout` (no answer in 15 s) is not retryable for the same reason.

## Attachments

`attachments[]` takes `{filename, contentBase64, contentType?, contentId?}` (5 MB of data each at most; `contentType` defaults to
`application/octet-stream`). An attachment by `storageKey` (the `email/send@1` interface allows one) is not supported
by this node alone, because a connector node cannot read the app's storage: it answers `invalid_input` and sends
nothing. Read the file first with a `storage/*` node and pass its bytes as `contentBase64`.

## Use it

`examples/ses-send-email.json` is ejected as `workflows/v1/ses-send-email/ses-send-email.json`: `POST
/ses/send` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is SES v2's `SendEmail` on `kit/fake-http.ts`. It recomputes the SigV4 signature of every request
as SES does (a wrong key id answers `UnrecognizedClientException`, a wrong secret `InvalidSignatureException`), refuses
an unverified sender and a suppressed recipient with `MessageRejected`, an unknown configuration set with
`NotFoundException`, and answers `{MessageId}`. A test scripts 403, 429, 5xx, a dropped connection or a timeout.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and credentials, to bind in the connection
```

`nodes/v1/ses/send-email/send-email.test.json` holds the cases without network (`blokctl test`): validation, a
missing credential, `storageKey`, and the outage (`apiBase` on a closed port).

## Changelog

- 0.2.0: `ses/send-email@1` takes `headers` and a file's `contentId`, to show it inside the html (CAT-92).
- 0.1.0: `ses/send-email@1`, implementing `email/send@1`.
