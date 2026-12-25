# sendgrid

Sends transactional e-mail through the SendGrid v3 Mail Send API (`POST /v3/mail/send`). SendGrid answers `202`
with no body; the message id comes in the `X-Message-Id` header.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `sendgrid/send-email@1` | `POST /v3/mail/send` (one personalization with `to`/`cc`/`bcc`, `from` and `reply_to` split into `{email, name}`, `content` text/plain then text/html, `attachments`, `custom_args` from `tags`) → `{status, id: X-Message-Id, provider}` | `invalid_input`, `unauthorized`, `forbidden`, `quota_exceeded`, `rate_limited`, `upstream_unavailable`, `timeout` | `email.send` |

`sendgrid/send-email@1` implements the family interface `email/send@1` (`interfaces/email/send@1.json`): input `to[]`,
`from`, `subject`, `html?`, `text?` (give one or both), `replyTo?`, `cc?`, `bcc?`, `attachments?`, `headers?`, `tags?`;
output `{status, id, provider}` with `status` `sent` or `maybe_sent` and `provider` `"sendgrid"`. A workflow can switch
between SES, Postmark, SendGrid, Mailgun and other `email/send@1` providers by changing only the node id and the
connection.

## Connection

`sendgrid`, provider `sendgrid`:

- `apiKey`: an API key with Mail Send access. It travels only in the `Authorization: Bearer` header and never appears
  in an error.
- `apiBase` (optional): another base URL, or the fake. Default `https://api.sendgrid.com`; an EU-pinned subuser uses
  `https://api.eu.sendgrid.com`.

```bash
blokctl connection add sendgrid --name sendgrid --field apiKey=<api key>
```

## Example step

```json
{
  "name": "welcome",
  "node": "sendgrid/send-email@1",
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
    }
  },
  "connect": {
    "sendgrid": "sendgrid"
  }
}
```

## Errors

SendGrid answers `{errors: [{message, field}]}`; the node's message joins them as `field: message`.

| SendGrid | code |
|---|---|
| 401, a missing key in the connection | `unauthorized` |
| 401 `Maximum credits exceeded` | `quota_exceeded` |
| 403 (a `from` that is not a verified Sender Identity, a key without Mail Send) | `forbidden` |
| 400, 413, any other 4xx | `invalid_input` |
| 429 | `rate_limited` |
| 5xx, no connection | `upstream_unavailable` |

The node does not declare `provider_rejected` (the `email/send@1` family lists it): SendGrid refuses a recipient later (a bounce or
a suppression shows in its events, not in the send's answer). The id is `""` in the rare 202 without `X-Message-Id`:
the e-mail was still accepted.

## Sending twice

SendGrid takes no idempotency key (no header or field that makes a repeated request send once), so the node cannot
let a retry send again. It sends only on the step's first start (`ctx.stepStarts` 1, or null outside a run). When the
step started before (a durable run retried it after `rate_limited` or `upstream_unavailable`, or replayed it after a
crash), it sends nothing and answers `{"status": "maybe_sent", "id": "", "provider": "sendgrid"}`: the first start may or
may not have sent the e-mail, and the workflow decides (look it up in SendGrid's logs or events, or alert someone).
`timeout` (no answer in 15 s) is not retryable for the same reason.

## Attachments

`attachments[]` takes `{filename, contentBase64, contentType?, contentId?}` (5 MB of data each at most; `contentType` defaults to
`application/octet-stream`). An attachment by `storageKey` (the `email/send@1` interface allows one) is not supported
by this node alone, because a connector node cannot read the app's storage: it answers `invalid_input` and sends
nothing. Read the file first with a `storage/*` node and pass its bytes as `contentBase64`.

## Use it

`examples/sendgrid-send-email.json` is ejected as `workflows/v1/sendgrid-send-email/sendgrid-send-email.json`: `POST
/sendgrid/send` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is SendGrid's `POST /v3/mail/send` on `kit/fake-http.ts`, with its error shape: no or a wrong key
answers 401, a missing `to`, `from` or `content` 400 naming the field, text/html before text/plain 400, an unverified
sender 403, and a send 202 with `X-Message-Id`. A test scripts `Maximum credits exceeded`, 429, 5xx, a dropped
connection or a timeout.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and credentials, to bind in the connection
```

`nodes/v1/sendgrid/send-email/send-email.test.json` holds the cases without network (`blokctl test`): validation, a
missing credential, `storageKey`, and the outage (`apiBase` on a closed port).

## Changelog

- 0.2.0: `sendgrid/send-email@1` takes `headers`, `ipPoolName` and a file's `contentId`, to show it inside the html (CAT-92).
- 0.1.0: `sendgrid/send-email@1`, implementing `email/send@1`.
