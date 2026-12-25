# smtp

Sends email through any SMTP server (a provider's relay, Gmail, SES, Postmark, a company mail server) with
[nodemailer](https://nodemailer.com), the one package in `package.json`.

| Node | What it does | Effects |
|---|---|---|
| `smtp/send-email@1` | `{from, to, subject, text?, html?, replyTo?, cc?, bcc?, attachments?: [{filename, contentBase64, contentType?, contentId?}], headers?}` → `{status: "sent", messageId, accepted, rejected, id, provider: "smtp"}`; `to`, `cc` and `bcc` are one address, a comma-separated list or a list. Implements `email/send@1` | `smtp.send` |

When the server refuses some recipients and takes the rest, the email goes out and the refused ones are in
`rejected`.

Errors are the catalog's common codes (`STANDARD.md`), picked by the server's reply code (RFC 5321) and quoting its
reply, never the login:

| code | when |
|---|---|
| `unauthorized` | 530 (a login is required), 534, 535 (the login was refused) |
| `forbidden` | a 5xx with a `5.7.x` enhanced code: relay denied, a sender the server does not allow |
| `invalid_input` | 501, 553, 555 (a malformed address or parameter); an empty `to` or `from`, refused before connecting |
| `provider_rejected` | 550 (mailbox unknown), 552, 554 and any other 5xx |
| `rate_limited` (retryable) | 450/451/452 in the server's words "too many…" or "try again later" |
| `upstream_unavailable` (retryable) | 421 and any other 4xx; a refused or closed connection, a TLS failure. The email may have been sent |
| `timeout` | no answer in time; the email may have been sent |

It implements `email/send@1` (`interfaces/email/send@1.json`): `id` is the Message-ID (empty when `maybe_sent`).

## Example step

```json
{
  "name": "welcome",
  "node": "smtp/send-email@1",
  "inputs": {
    "from": "App <hello@example.com>",
    "to": "${request.body.email}",
    "subject": "Welcome",
    "text": "Glad to have you."
  },
  "connect": { "smtp": "smtp" }
}
```

## Connection

`smtp`, provider `smtp`:

- `host`; `port` (optional: 465 when `secure`, else 587).
- `user`, `password` (optional: leave both out for a relay that takes no AUTH). The password never appears in an error.
- `secure` (optional): `true` for TLS from the first byte (port 465); otherwise the connection upgrades with STARTTLS
  when the server offers it.

Fields arrive as text (`"587"`, `"true"`), the way `blokctl connection add --field` stores them.

```bash
blokctl connection add smtp --name smtp --field host=smtp.example.com --field port=587 --field user=<login> --field password=<password>
```

## Sending twice

SMTP takes no idempotency key and has no way to ask whether an email went out. So the node sends only when
`ctx.stepStarts` is 1. A step that has started before (a crash or a timeout after it began) sends nothing and answers
`{"status": "maybe_sent"}`: the workflow decides whether a possible duplicate is worth a second send.
`upstream_unavailable` and `timeout` also say the email may have been sent.

## Use it

`examples/smtp-send-email.json` is ejected as `workflows/v1/smtp-send-email/smtp-send-email.json`: `POST /smtp/send`
for a signed-in caller, rate limited, every error code given a status. It passes `blokctl check`. The app needs
`nodemailer` in its own `package.json` (`bun add nodemailer@10.6.7`).

## Fake and tests

SMTP is not HTTP, so `fake/server.ts` is an SMTP sink on `Bun.listen` rather than `kit/fake-http.ts`, with the kit's
habits (a free port on 127.0.0.1, every email recorded, `reset()`, `stop()`). It asks for `AUTH PLAIN` before `MAIL`
(535 for a wrong login, 530 for none), and its recipients script what real servers do: `nobody@fake.test` gets 550,
`busy@fake.test` 451, `relay@elsewhere.test` 550 5.7.1, `bad-syntax@fake.test` 553, `closing@fake.test`
421, and an email to `drop@fake.test` is taken whole before the connection closes without a 250.

```bash
bun install          # from this folder: nodemailer, from bun.lock
bun test             # against the sink
bun run fake         # the sink alone: prints host, port, user and password
```

`send-email.test.json` beside the contract holds the cases `blokctl test` runs without network (an empty `to`, a
closed port on 127.0.0.1).

## Changelog

- 0.3.0: `smtp/send-email@1` takes `attachments` (one with `contentId` shows inside the html) and `headers`; the connection takes `requireTLS`, `ignoreTLS`, `servername`, `ca` and a DKIM key (CAT-92).
- 0.2.0: catalog standard v1. Errors are the common codes by SMTP reply (`smtp_refused` became `unauthorized`/
  `forbidden`/`invalid_input`/`provider_rejected`, `smtp_rate_limited` stays `rate_limited` for "too many" replies
  while 421 and other 4xx became `upstream_unavailable`, `smtp_unreachable` became `upstream_unavailable`, and a
  timeout is `timeout`). Implements `email/send@1`: new optional `cc` and `bcc`, the output adds `id` and `provider`.
  An empty `to` or `from` is refused before connecting. `send-email.test.json`.
- 0.1.0: `smtp/send-email@1`.
