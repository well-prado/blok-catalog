# clicksign

Sends documents for electronic signature with Clicksign (API v3, envelopes), reads an envelope's status, and verifies
Clicksign webhooks. `send` and `status` implement the `esign/send@1` and `esign/status@1` family interfaces, as do
`zapsign` and `docusign`: a workflow can swap one for another.

| Node | What it does | Effects |
|---|---|---|
| `clicksign/send@1` | `{document: {filename, contentBase64}, signers: [{name, email, phone?}], name?, message?, deadline?, locale?}` → `{envelopeId, status: "sent", providerStatus: "running"}` | `clicksign.send` |
| `clicksign/status@1` | `{envelopeId}` → `{envelopeId, status, providerStatus, name?, deadline?}` | `clicksign.read` |
| `clicksign/verify-webhook@1` | `{payload: <raw body>, signature: <Content-Hmac>}` → `{valid: true, event, payload}` or `{valid: false}` | none |

`send` makes these calls, in order: `POST /api/v3/envelopes` (name, `auto_close`, `block_after_refusal`,
`default_message`, `deadline_at`, `metadata.blok_step_key`), `POST .../documents` (`content_base64` as a
`data:<type>;base64,` URI), and for each signer `POST .../signers` (notified by email) plus two
`POST .../requirements` (`agree`/`sign` on the document, and `provide_evidence`/`email` authentication), then
`PATCH /api/v3/envelopes/{id}` with `status: running`, which emails the signers.

The document is `contentBase64` (with its `filename`, whose extension sets the type; PDF when unknown), up to about
5 MB. The interface also allows `{storageKey}`, but the core has no reader for it yet, so v0.1 declares only
`contentBase64`.

## Status

Every esign node answers the same `status` set: `draft | sent | signed | declined | canceled | expired`, with the
provider's own word in `providerStatus`. Clicksign's envelope statuses map as `draft` → `draft`, `running` → `sent`,
`closed` → `signed`, `canceled` → `canceled`. Clicksign ends an envelope that a signer refused (with
`block_after_refusal`) or whose deadline passed as `canceled` too, without telling which on the envelope: this node
cannot answer `declined` or `expired`; the webhook's `event` (`refusal`, `deadline`) can.

## Errors

In Clicksign's words (`detail` and the JSON:API `pointer`), never with the token: `invalid_input` (no signers, refused
before calling; Clicksign's 400/422, e.g. an invalid email), `unauthorized` (401), `quota_exceeded` (402: the plan's
limit), `forbidden` (403: account blocked), `not_found` (404), `conflict` (409), `rate_limited` (429, with
`Retry-After`), `upstream_unavailable` (5xx, a dropped connection, nothing listening), `timeout` (15 s).

## Sending twice: a step that restarts halfway

Clicksign takes no idempotency key and `send` is several calls, so a crash can stop it anywhere. The envelope's
`metadata` carries `ctx.stepKey`. When a step has started before (`ctx.stepStarts > 1`), `send` first lists the
envelopes with that `name` (`filter[name]`, newest first) and looks for its stepKey:

- found and no longer a draft (it was activated, so the signers were emailed): it answers that envelope, sending
  nothing;
- found as a draft (the step stopped before activation; nobody was emailed): it deletes that draft and builds the
  envelope again;
- not found: it builds the envelope.

So `rate_limited`, `upstream_unavailable` and `timeout` are `retryable`. Also, a refusal or an outage after the
envelope was created but before activation deletes that draft (best effort) before answering the error. A failure of
the activation itself keeps the envelope and says it may have been sent: the retry finds it. The lookup reads the
first page of envelopes with that exact name (20, newest first).

## Webhooks

Clicksign signs each webhook with the webhook's HMAC secret: `Content-Hmac: sha256=<hex HMAC-SHA256 of the raw
body>`. `verify-webhook` computes it over `payload` exactly as given and compares in constant time, so pass the body
byte for byte. A signature that does not verify answers `{"valid": false}` and nothing from the body. When it
verifies, `event` is the body's `event.name` (`sign`, `close`, `auto_close`, `refusal`, `deadline`, ...) and `payload`
the whole body, parsed.

## Connection

`clicksign`, provider `clicksign`:

- `accessToken`: the account's API access token. Sent as the `Authorization` header, as Clicksign documents it.
- `webhookSecret`: the webhook's HMAC SHA256 secret (for `verify-webhook`).
- `apiBase` (optional): `https://sandbox.clicksign.com` for the sandbox, or the fake. Default `https://app.clicksign.com`.

```bash
blokctl connection add clicksign --name clicksign --field accessToken=<token> --field webhookSecret=<hmac secret>
```

## Shared code

The nodes share `nodes/v1/clicksign/lib/client.ts` (the HTTP call, its timeout and the error mapping), a module with
`module.json` id `clicksign/lib@1` that each contract lists in `"uses": {"modules": [..]}`, so `blokctl check` sees
no import leaving a node's folder and `blokctl node add` brings the module along.

## Use it

`examples/clicksign-contract.json` is ejected as `workflows/v1/clicksign-contract/clicksign-contract.json`: `POST
/contracts/clicksign` for a signed-in caller sends a document; rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is the API v3's envelopes (list with `filter[name]`, create, read, activate, delete a draft),
documents, signers and requirements on `kit/fake-http.ts`, in JSON:API: a wrong token answers 401, an invalid email
422 with its pointer, a `content_base64` that is not a data URI 422, activation without an authentication requirement
per signer 422, deleting an active envelope 422. It also exports `sign(body)`, the `Content-Hmac` Clicksign would send.
A test scripts 402, 403, 404, 409, 429, 5xx, a dropped connection (also halfway through a send, to restart it) and a
server that never answers.

Each node also carries `<name>.test.json` (the cases `blokctl test` runs in an app): input refused before calling,
`apiBase` at `127.0.0.1:1` answering `upstream_unavailable`, a signed body that verifies and two that do not.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, token and webhook secret
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "send",
    "node": "clicksign/send@1",
    "inputs": {
      "document": {
        "filename": "${request.body.filename}",
        "contentBase64": "${request.body.contentBase64}"
      },
      "signers": "${request.body.signers}",
      "name": "${request.body.name}",
      "message": "${request.body.message}"
    },
    "connect": {
      "clicksign": "clicksign"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- First release: `clicksign/send@1` (API v3 envelope; implements `esign/send@1`; a restarted step finds its envelope by the step key in its metadata), `clicksign/status@1` (implements `esign/status@1`) and `clicksign/verify-webhook@1` (Content-Hmac).
