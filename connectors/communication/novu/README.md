# novu

Hands an e-mail to [Novu](https://novu.co), its cloud or your own server, and says what became of it. Its words, its look and
the steps before it (a delay, a digest, another channel) are then changed in Novu, without a deploy of the app.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `novu/send-email@1` | `{workflow, name?, to, subscriberId?, subject, html? or text?, replyTo?, key?, waitMs?}` → `{status, key, messageId?, why?}` | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `provider_rejected`, `quota_exceeded`, `rate_limited`, `upstream_unavailable`, `timeout` | `email.send` |

`workflow` is one kind of e-mail (`invoice-due`). The first one of a kind makes its workflow in Novu, with one e-mail step that
shows `payload.subject` and `payload.html`; one that is there stays as it is.

| `status` | Meaning |
|---|---|
| `sent` | the provider took it |
| `accepted` | Novu has it and is not done after `waitMs` (15 s): a delay, a digest, a slow provider |
| `skipped` | a rule of the workflow left it out |
| `maybe_sent` | the provider did not answer Novu, so nobody knows; do not send it again by yourself |

A text goes as HTML, escaped. Novu runs the `{{ }}` it finds in a value, so the node takes their meaning away: what a person
wrote stays a text.

## Connection

`novu`, provider `novu`: `apiKey`, the secret key of one environment, and `apiBase` for your own server (default
`https://api.novu.co`; the EU has `https://eu.api.novu.co`). The environment needs an e-mail integration that is on.

```bash
blokctl connection add novu --name novu --field apiKey=<key> --field apiBase=https://novu.example.com
```

## Sending twice

Novu does not drop a second event with the same `transactionId`: it sends it again. So the node asks for its `key` first and
hands over only what Novu does not know. The key is the step's own, or yours (`invoice:7`), which holds across runs. A retry is
safe after every error.

## When Novu is down

Every error but `timeout` means that nothing was sent, so the app can send the e-mail another way:

```json
{ "name": "handed", "node": "novu/send-email@1", "retries": 0, "inputs": { "..": ".." }, "connect": { "novu": "novu" },
  "catch": { "as": "refused", "codes": ["invalid_input", "unauthorized", "forbidden", "not_found", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable"] } },
{ "name": "direct", "if": "${refused} != null", "node": "mail/send-template@1", "inputs": { "..": ".." }, "connect": { "mail": "mail" } }
```

An app without the `novu` connection gets `unauthorized`, so the same workflow works before Novu is there. Keep an e-mail whose
link or code opens an account out of Novu: it keeps what it sends.

## Use it

`examples/novu-send-email.json` is ejected as `workflows/v1/novu-send-email/novu-send-email.json`: `POST /novu/send` for a
signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is the part of the API the node calls, on `kit/fake-http.ts`: like Novu 3.21 it sends the same
`transactionId` twice. The node was also run against a real server of that version, Novu em BLOK. Not covered: Novu's cloud,
topics, other channels.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0 (2026-12-27): first version, with `novu/send-email@1` (Plane NOVU-28).
