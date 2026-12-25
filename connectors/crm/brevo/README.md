# brevo

Adds contacts to lists and sends transactional e-mail through Brevo (formerly Sendinblue), API v3.

| Node | What it does | Effects |
|---|---|---|
| `brevo/add-contact@1` | `POST /v3/contacts`: `{email, attributes?, listIds?, updateEnabled?, emailBlacklisted?, smsBlacklisted?, extId?}` → `{status: "created" \| "updated", id}` (201 created with its id; 204 updated, id null) | `brevo.write` |
| `brevo/send-email@1` | `POST /v3/smtp/email`, implements `email/send@1`: `{to[], from, subject, html?, text?, replyTo?, cc?, bcc?, attachments?[{filename, contentBase64}], headers?, tags?}` → `{id, provider: "brevo"}` | `brevo.send` |

`updateEnabled` is true by default, so `add-contact` is an upsert by e-mail that also adds the contact to `listIds`;
with `updateEnabled: false` an existing e-mail answers `conflict`. Addresses are `ana@example.com` or
`"Ana <ana@example.com>"`; attachments are base64 (at most about 5 MB together).

Errors, the catalog's common codes: `invalid_input` (an input the node refuses before sending, or Brevo's 400
`invalid_parameter`/`missing_parameter`, e.g. an unverified sender), `unauthorized` (401: a wrong key),
`forbidden` (403 `permission_denied`, e.g. an IP not in the key's allow list), `not_found` (add-contact: an unknown
list), `conflict` (add-contact: 400 `duplicate_parameter`), `quota_exceeded` (402, `not_enough_credits`),
`provider_rejected` (any other 4xx), `rate_limited` (429, with `Retry-After`), `upstream_unavailable` (a 5xx, a
refused or dropped connection, an answer without a `messageId`), `timeout` (no answer in 15 s).

## Connection

`brevo`, provider `brevo`:

- `apiKey`: a Brevo API key (`xkeysib-…`, SMTP & API > API keys). It travels only in the `api-key` header and never
  appears in an error.
- `apiBase` (optional): default `https://api.brevo.com`. The tests point it at the fake.

```bash
blokctl connection add brevo --name brevo --field apiKey=<xkeysib-...>
```

## Sending twice

`send-email` puts `ctx.stepKey` in the message's `headers` as Brevo's `idempotencyKey`: a step retried or replayed
within Brevo's 15 minutes sends the e-mail once, so `timeout` and `upstream_unavailable` are retryable. A retry later
than 15 minutes after the first send (a long backoff) can send a second e-mail. Outside a run there is no step key
and no idempotency.

`add-contact` with `updateEnabled` (the default) is keyed by the e-mail: running it again updates the same contact.
`timeout` is not retryable for it, because with `updateEnabled: false` the retry would answer `conflict` for the
contact its first start created.

## Use it

`examples/brevo-welcome.json` is ejected as `workflows/v1/brevo-welcome/brevo-welcome.json`: `POST
/crm/brevo/welcome` for a signed-in caller, rate limited, every error code given a status; it adds the contact to a
list and sends the welcome e-mail.

## Fake and tests

`fake/server.ts` is Brevo's contact create/update and transactional e-mail on `kit/fake-http.ts`, with Brevo's
`{code, message}` errors: a wrong key answers 401, an unknown list 404, an existing contact without `updateEnabled`
400 `duplicate_parameter`, an unverified sender 400; the e-mail endpoint answers a repeated `idempotencyKey` with the
first `messageId`. A test scripts 402, 403, 429, 5xx or a dropped connection. Each node also carries
`<name>.test.json` for `blokctl test` (cases that need no network).

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key, to bind as apiBase and apiKey
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "contact",
    "node": "brevo/add-contact@1",
    "inputs": {
      "email": "${request.body.email}",
      "attributes": {
        "FIRSTNAME": "${request.body.firstName}"
      },
      "listIds": [
        2
      ]
    },
    "connect": {
      "brevo": "brevo"
    }
  },
  {
    "name": "welcome",
    "node": "brevo/send-email@1",
    "inputs": {
      "to": [
        "${request.body.email}"
      ],
      "from": "Loja <hello@example.com>",
      "subject": "Bem-vindo!",
      "html": "<p>Oi, ${request.body.firstName}!</p>"
    },
    "connect": {
      "brevo": "brevo"
    }
  }
]
```

## Changelog

### 0.2.0 - 2026-12-25

- `brevo/send-email@1` takes `cc`, `bcc` and `headers` (CAT-92).

### 0.1.0 - 2026-12-20

- First release: `brevo/add-contact@1` and `brevo/send-email@1` (implements `email/send@1`) (CAT-21).
