# smtp

Sends email through any SMTP server (a provider's relay, Gmail, SES, Postmark, a company mail server) with
[nodemailer](https://nodemailer.com), the one package in `package.json`.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `smtp/send-email@1` | `{from, to, subject, text?, html?, replyTo?}` → `{status: "sent", messageId, accepted, rejected}`; `to` is one address, a comma-separated list or a list | `smtp_refused` (a 5xx reply: a wrong login, a sender or every recipient refused), `smtp_rate_limited` (a temporary 4xx reply: too many messages, greylisting, a busy server; try later), `smtp_unreachable` (no answer, a closed connection, a TLS failure) | `smtp.send` |

When the server refuses some recipients and takes the rest, the email goes out and the refused ones are in
`rejected`.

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
`smtp_unreachable` also says the email may have been sent.

## Use it

`examples/smtp-send-email.json` is ejected as `workflows/v1/smtp-send-email/smtp-send-email.json`: `POST /smtp/send`
for a signed-in caller, rate limited, every error code given a status. It passes `blokctl check`. The app needs
`nodemailer` in its own `package.json` (`bun add nodemailer@10.6.7`).

## Fake and tests

SMTP is not HTTP, so `fake/server.ts` is an SMTP sink on `Bun.listen` rather than `kit/fake-http.ts`, with the kit's
habits (a free port on 127.0.0.1, every email recorded, `reset()`, `stop()`). It asks for `AUTH PLAIN` before `MAIL`
(535 for a wrong login, 530 for none), and its recipients script what real servers do: `nobody@fake.test` gets 550,
`busy@fake.test` 451, and an email to `drop@fake.test` is taken whole before the connection closes without a 250.

```bash
bun install          # from this folder: nodemailer, from bun.lock
bun test             # against the sink
bun run fake         # the sink alone: prints host, port, user and password
```
