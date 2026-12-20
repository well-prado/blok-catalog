# zapsign

Sends PDFs for electronic signature with ZapSign (API v1) and reads a document's status. `send` and `status`
implement the `esign/send@1` and `esign/status@1` family interfaces, as do `clicksign` and `docusign`: a workflow can
swap one for another.

| Node | What it does | Effects |
|---|---|---|
| `zapsign/send@1` | `POST /api/v1/docs/` (one call): `{document: {filename: "*.pdf", contentBase64}, signers: [{name, email, phone?}], name?, message?, deadline?, lang?}` → `{envelopeId, status: "sent", providerStatus: "pending", signUrl, signers: [{name, email, status, signUrl}]}`, or `{status: "maybe_sent"}` | `zapsign.send` |
| `zapsign/status@1` | `GET /api/v1/docs/{token}/`: `{envelopeId}` → `{envelopeId, status, providerStatus, signers: [{name, email, status, signUrl}], signedFileUrl?}` | `zapsign.read` |

`send` uploads the PDF as `base64_pdf` with its signers (each with `send_automatic_email: true`; `phone` as
`+55 11 99999-8888`, `+5511999998888` or `+<country> <number>`, split into ZapSign's `phone_country` and
`phone_number`), `custom_message`, `date_limit_to_sign` and `external_id` = `ctx.stepKey`. `envelopeId` is ZapSign's
document `token`; `signUrl` is the first signer's `sign_url` (each signer's is in `signers`), for a page that opens
the signature at once.

The document is `contentBase64` with a `.pdf` `filename` (ZapSign's upload takes PDFs), up to about 5 MB. The interface
also allows `{storageKey}`, but the core has no reader for it yet, so v0.1 declares only `contentBase64`.

## Status

Every esign node answers the same `status` set: `draft | sent | signed | declined | canceled | expired`, with the
provider's own word in `providerStatus`. ZapSign's document statuses map as `pending` → `sent` (or `expired` once its
`date_limit_to_sign` has passed), `signed` → `signed`, `refused` → `declined`; a document with `deleted: true` is
`canceled`. `signedFileUrl` is ZapSign's link to the signed PDF, which expires 60 minutes after it is given.

## Errors

In ZapSign's words (`detail`, `message`, or a field's list of problems), never with the token: `invalid_input`
(refused before calling: no signers, a file that is not a `.pdf`, a phone without its country; or ZapSign's 400),
`unauthorized` (401), `quota_exceeded` (402: the plan's limit), `forbidden` (403), `not_found` (404), `rate_limited`
(429, with `Retry-After`), `upstream_unavailable` (5xx, a dropped connection, nothing listening), `timeout` (15 s).

## Sending twice

ZapSign takes no idempotency key, and `external_id` is only a label: its list endpoint cannot search by it. So `send`
sends only when `ctx.stepStarts` is 1. A step that has started before (a crash or a timeout after it began) sends
nothing and answers `{"status": "maybe_sent"}`: the workflow decides whether a possible second document is worth it
(ZapSign's panel shows the document with that `external_id`). `upstream_unavailable` after the request left says the
document may have been created. `timeout` is not retryable on `send`.

## Connection

`zapsign`, provider `zapsign`:

- `apiToken`: the account's API token. Sent only as `Authorization: Bearer`.
- `apiBase` (optional): `https://sandbox.api.zapsign.com.br` for the sandbox, or the fake. Default `https://api.zapsign.com.br`.

```bash
blokctl connection add zapsign --name zapsign --field apiToken=<token>
```

## Shared code

The nodes share `nodes/v1/zapsign/lib/client.ts` (the HTTP call, its timeout and the error mapping), a module with
`module.json` id `zapsign/lib@1` that each contract lists in `"uses": {"modules": [..]}`, so `blokctl check` sees
no import leaving a node's folder and `blokctl node add` brings the module along.

## Use it

`examples/zapsign-contract.json` is ejected as `workflows/v1/zapsign-contract/zapsign-contract.json`: `POST
/contracts/zapsign` for a signed-in caller sends a PDF; rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is `POST /api/v1/docs/` and `GET /api/v1/docs/{token}/` on `kit/fake-http.ts`: a wrong token answers
401, bytes that are not a PDF 400 `detail`, signers missing 400 `{"signers": [..]}`, an unknown token 404. A test
changes a stored document to see each status mapped, and scripts 402, 403, 404, 429, 5xx, a dropped connection and a
server that never answers.

Each node also carries `<name>.test.json` (the cases `blokctl test` runs in an app): input refused before calling, and
`apiBase` at `127.0.0.1:1` answering `upstream_unavailable`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "send",
    "node": "zapsign/send@1",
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
      "zapsign": "zapsign"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- First release: `zapsign/send@1` (one call, implements `esign/send@1`, answers the sign URLs) and `zapsign/status@1` (implements `esign/status@1`).
