# mailgun

Sends transactional e-mail through Mailgun (`POST /v3/<domain>/messages`) as a multipart form with basic auth
`api:<key>`, in the region the connection names: US (`api.mailgun.net`) or EU (`api.eu.mailgun.net`).

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `mailgun/send-email@1` | `POST /v3/<domain>/messages` (`from`, one `to`/`cc`/`bcc` field per address, `subject`, `text`, `html`, `h:Reply-To`, `v:<key>` user variables from `tags`, `attachment` files) → `{status, id: the message id without <>, provider}` | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `quota_exceeded`, `rate_limited`, `upstream_unavailable`, `timeout` | `email.send` |

`mailgun/send-email@1` implements the family interface `email/send@1` (`interfaces/email/send@1.json`): input `to[]`,
`from`, `subject`, `html?`, `text?` (give one or both), `replyTo?`, `cc?`, `bcc?`, `attachments?`, `headers?`, `tags?`;
output `{status, id, provider}` with `status` `sent` or `maybe_sent` and `provider` `"mailgun"`. A workflow can switch
between SES, Postmark, SendGrid, Mailgun and other `email/send@1` providers by changing only the node id and the
connection.

## Connection

`mailgun`, provider `mailgun`:

- `apiKey`: a Mailgun API key or a domain sending key. It travels only in the `Authorization: Basic` header and never
  appears in an error.
- `domain`: the sending domain (`mg.example.com`).
- `region` (optional): `us` (default, `https://api.mailgun.net`) or `eu` (`https://api.eu.mailgun.net`), the region
  where the domain was created. Another value answers `invalid_input`.
- `apiBase` (optional): another base URL, or the fake; it wins over `region`.

```bash
blokctl connection add mailgun --name mailgun --field apiKey=<api key> --field domain=mg.example.com --field region=eu
```

## Example step

```json
{
  "name": "welcome",
  "node": "mailgun/send-email@1",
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
    "mailgun": "mailgun"
  }
}
```

## Errors

Mailgun answers `{message}` (or a plain `Forbidden` on 401); the node's message is Mailgun's.

| Mailgun | code |
|---|---|
| 401, a missing key or domain in the connection | `unauthorized` |
| 402 | `quota_exceeded` |
| 403 (a sandbox domain sending to a recipient it has not authorized, a disabled domain) | `forbidden` |
| 404 (`Domain not found`) | `not_found` |
| 400, any other 4xx, an unknown `region` | `invalid_input` |
| 429 | `rate_limited` |
| 5xx, no connection | `upstream_unavailable` |

The node does not declare `provider_rejected` (the `email/send@1` family lists it): Mailgun refuses a suppressed recipient later (a
`failed` event), not in the send's answer.

## Sending twice

Mailgun takes no idempotency key (no header or field that makes a repeated request send once), so the node cannot
let a retry send again. It sends only on the step's first start (`ctx.stepStarts` 1, or null outside a run). When the
step started before (a durable run retried it after `rate_limited` or `upstream_unavailable`, or replayed it after a
crash), it sends nothing and answers `{"status": "maybe_sent", "id": "", "provider": "mailgun"}`: the first start may or
may not have sent the e-mail, and the workflow decides (look it up in Mailgun's logs or events, or alert someone).
`timeout` (no answer in 15 s) is not retryable for the same reason.

## Attachments

`attachments[]` takes `{filename, contentBase64, contentType?, contentId?}` (5 MB of data each at most; `contentType` defaults to
`application/octet-stream`). An attachment by `storageKey` (the `email/send@1` interface allows one) is not supported
by this node alone, because a connector node cannot read the app's storage: it answers `invalid_input` and sends
nothing. Read the file first with a `storage/*` node and pass its bytes as `contentBase64`.

## Use it

`examples/mailgun-send-email.json` is ejected as `workflows/v1/mailgun-send-email/mailgun-send-email.json`: `POST
/mailgun/send` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is Mailgun's `POST /v3/<domain>/messages` on `kit/fake-http.ts`: it parses the multipart form, answers
a wrong key with a plain-text 401 `Forbidden`, an unknown domain with 404 `Domain not found`, a missing `from`, `to` or
body with 400, and a send `{id: "<...@domain>", message: "Queued. Thank you."}`. A test scripts 400, 402, 403, 429,
5xx, a dropped connection or a timeout; the region tests stub `fetch` to see the US and EU hosts.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and credentials, to bind in the connection
```

`nodes/v1/mailgun/send-email/send-email.test.json` holds the cases without network (`blokctl test`): validation, a
missing credential, `storageKey`, and the outage (`apiBase` on a closed port).

## Changelog

- 0.2.0: `mailgun/send-email@1` takes `headers` and a file's `contentId`, to show it inside the html (CAT-92).
- 0.1.0: `mailgun/send-email@1`, implementing `email/send@1`.
