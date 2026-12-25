# postmark

Sends transactional e-mail through Postmark (`POST /email`), with the server token in `X-Postmark-Server-Token`, on
the server's default transactional stream or the `messageStream` you name.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `postmark/send-email@1` | `POST /email` (`From`, `To`, `Cc`, `Bcc`, `Subject`, `HtmlBody`, `TextBody`, `ReplyTo`, `Metadata` from `tags`, `Attachments`, `MessageStream`) → `{status, id: MessageID, provider}` | `invalid_input`, `unauthorized`, `forbidden`, `provider_rejected`, `quota_exceeded`, `rate_limited`, `upstream_unavailable`, `timeout` | `email.send` |

`postmark/send-email@1` implements the family interface `email/send@1` (`interfaces/email/send@1.json`): input `to[]`,
`from`, `subject`, `html?`, `text?` (give one or both), `replyTo?`, `cc?`, `bcc?`, `attachments?`, `headers?`, `tags?`, `messageStream?`;
output `{status, id, provider}` with `status` `sent` or `maybe_sent` and `provider` `"postmark"`. A workflow can switch
between SES, Postmark, SendGrid, Mailgun and other `email/send@1` providers by changing only the node id and the
connection.

## Connection

`postmark`, provider `postmark`:

- `serverToken`: a Server API token (Servers → your server → API Tokens). It travels only in the
  `X-Postmark-Server-Token` header and never appears in an error.
- `apiBase` (optional): another base URL, or the fake. Default `https://api.postmarkapp.com`.

```bash
blokctl connection add postmark --name postmark --field serverToken=<server token>
```

## Example step

```json
{
  "name": "welcome",
  "node": "postmark/send-email@1",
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
    "messageStream": "outbound"
  },
  "connect": {
    "postmark": "postmark"
  }
}
```

## Errors

Postmark's `ErrorCode` decides (https://postmarkapp.com/developer/api/overview#error-codes); the message is Postmark's
own, prefixed with the code.

| Postmark | code |
|---|---|
| 10 (no or a wrong token), a missing token in the connection | `unauthorized` |
| 400 (no sender signature), 401 (signature not confirmed), 406 (inactive recipient: bounced, complained, suppressed), 412 (account pending approval) | `provider_rejected` |
| 405 (the account ran out of credits) | `quota_exceeded` |
| 300 (invalid e-mail request), an unknown message stream, any other 422 | `invalid_input` |
| HTTP 403 | `forbidden` |
| HTTP 429 | `rate_limited` |
| 5xx, no connection | `upstream_unavailable` |

## Sending twice

Postmark takes no idempotency key (no header or field that makes a repeated request send once), so the node cannot
let a retry send again. It sends only on the step's first start (`ctx.stepStarts` 1, or null outside a run). When the
step started before (a durable run retried it after `rate_limited` or `upstream_unavailable`, or replayed it after a
crash), it sends nothing and answers `{"status": "maybe_sent", "id": "", "provider": "postmark"}`: the first start may or
may not have sent the e-mail, and the workflow decides (look it up in Postmark's logs or events, or alert someone).
`timeout` (no answer in 15 s) is not retryable for the same reason.

## Attachments

`attachments[]` takes `{filename, contentBase64, contentType?, contentId?}` (5 MB of data each at most; `contentType` defaults to
`application/octet-stream`). An attachment by `storageKey` (the `email/send@1` interface allows one) is not supported
by this node alone, because a connector node cannot read the app's storage: it answers `invalid_input` and sends
nothing. Read the file first with a `storage/*` node and pass its bytes as `contentBase64`.

## Use it

`examples/postmark-send-email.json` is ejected as `workflows/v1/postmark-send-email/postmark-send-email.json`: `POST
/postmark/send` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is Postmark's `POST /email` on `kit/fake-http.ts`, with its error shape `{ErrorCode, Message}`: no
or a wrong token answers 401 code 10, a sender without a signature 422 code 400, an inactive recipient 422 code 406,
an unknown stream 422, and a send `{To, SubmittedAt, MessageID, ErrorCode: 0, Message: "OK"}`. A test scripts 300,
405, 429, 5xx, a dropped connection or a timeout.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and credentials, to bind in the connection
```

`nodes/v1/postmark/send-email/send-email.test.json` holds the cases without network (`blokctl test`): validation, a
missing credential, `storageKey`, and the outage (`apiBase` on a closed port).

## Changelog

- 0.2.0: `postmark/send-email@1` takes `headers` and a file's `contentId`, to show it inside the html (CAT-92).
- 0.1.0: `postmark/send-email@1`, implementing `email/send@1`.
