# nfeio

Brazilian service invoices (NFS-e) with [NFE.io](https://nfe.io/docs/) (API v1, plain `fetch`, no SDK): issue, read,
cancel, and the webhook signature check. The nodes implement the catalog's fiscal interfaces, so an app can swap
NFE.io for another issuer (`focusnfe`) without touching its workflow's shape.

| Node | Implements | What it does | Effects |
|---|---|---|---|
| `nfeio/issue-nfse@1` | `fiscal/issue@1` | `POST /v1/companies/:companyId/serviceinvoices`: `{externalId?, amountCents, service, customer, municipalCode?, issuedAt?}` → the invoice | `nfeio.invoice` |
| `nfeio/get@1` | `fiscal/get@1` | `GET .../serviceinvoices/:id`, or `.../external/:externalId` for an id `external:<externalId>` → the invoice | none |
| `nfeio/cancel@1` | `fiscal/cancel@1` | `DELETE .../serviceinvoices/:id`: `{id, reason?}` → `{id, status, providerStatus, xmlUrl, messages}` | `nfeio.cancel` |
| `nfeio/verify-webhook@1` | | `X-Hub-Signature` against the raw body: `{headers, rawBody}` → `{valid: true}` | none |

The invoice is `{id, kind: "nfse", status, providerStatus, number, verificationCode, accessKey: null, pdfUrl, xmlUrl,
messages, externalId}`. `status` is the shared word, from NFE.io's `flowStatus`: `processing` (the `Waiting*` and
`PullFromCityHall` states), `authorized` (`Issued`, and `CancelFailed`: the invoice still stands), `rejected`
(`IssueFailed`: `messages` holds `flowMessage`), `cancelling` (`WaitingSendCancel`), `cancelled`. `providerStatus`
keeps NFE.io's word. Once issued, `get` asks NFE.io for the PDF and XML and answers the addresses it redirects to
(null when it answers the file itself or fails: the read still answers).

**Money is in centavos** (`amountCents: 4990` is R$ 49,90), sent as NFE.io's decimal `servicesAmount`, built from the
digits, never by float division. `customer.document` is a CPF (11 digits) or CNPJ (14), sent as NFE.io's numeric
`federalTaxNumber` with `type` `NaturalPerson` or `LegalEntity`. `service.serviceCode` is NFE.io's `cityServiceCode`;
with `municipalTaxCode`, that becomes `cityServiceCode` and `serviceCode` the `federalServiceCode`. `issRate` is a
percent in the input (5 is 5%) and a fraction at NFE.io (0.05). `issWithheld` is not sent: the company's settings at
NFE.io decide retention. `municipalCode` is accepted for `fiscal/issue@1` and not sent: NFE.io takes the issuer's
city from the company. `cancel`'s `reason` is not sent either: NFE.io v1 takes none.

## Issuing twice

NFE.io takes no idempotency key. Each invoice carries `externalId` (the input's, an order id is best; else
`blok-<sha256(ctx.stepKey)>`), NFE.io refuses a second invoice with the same one (400 "já existe"), and
`GET .../external/:externalId` reads it back. So:

- a step that has started before (`ctx.stepStarts > 1`) **sends nothing**: it reads the invoice by externalId and
  answers it, or, when NFE.io lists none yet, answers `status: "maybe_sent"` with `id: "external:<externalId>"`.
  Polling `nfeio/get@1` with that id finds the invoice once NFE.io has it; `not_found` for long means the first start
  never reached NFE.io, and the app may issue again with the same externalId (NFE.io refuses a duplicate);
- a 400 "já existe" on issue reads the externalId and answers that invoice;
- `upstream_unavailable` and `rate_limited` are `retryable` (the retry reads before it could send); `timeout` is not:
  NFE.io may have issued it.

## Errors

| Code | NFE.io | Retryable |
|---|---|---|
| `invalid_input` | 400 and other 4xx (issue): NFE.io's `message` | no |
| `unauthorized` | 401, no `apiKey` or `companyId` in the connection; verify-webhook: no `webhookSecret`. Never carries the key | no |
| `invalid_signature` | verify-webhook: an `X-Hub-Signature` that is missing or does not match the body | no |
| `forbidden` | 403 | no |
| `not_found` | 404 (get, cancel) | no |
| `conflict` | cancel: the invoice is not issued (still processing, failed) | no |
| `rate_limited` | 429 | yes |
| `upstream_unavailable` | 5xx, connection refused or dropped, DNS | yes |
| `timeout` | no answer in 10 s, or 408 | get, cancel: yes; issue: no |

## Webhook

NFE.io signs each webhook in `X-Hub-Signature` as `sha1=` and the HMAC-SHA1 of the **raw body** with the webhook's
secret, in hex (upper case). Pass the body exactly as received (not parsed and re-serialized JSON) as `rawBody`, and
the request's headers as `headers` (`X-Hub-Signature` matched in any case); the node compares in constant time, and a
bad or missing signature is `invalid_signature`. NFE.io signs no timestamp, so a captured notification
can be sent again: deduplicate by the `X-Hook-Id` header (the same across retries of one event). Webhooks are set per
account in NFE.io's `/v2/webhooks` with a secret of 32 to 64 characters.

## Connection

`nfeio`, provider `nfeio`: `apiKey` (secret), `companyId`, `webhookSecret` (secret, verify-webhook only), `apiBase`
(optional, default `https://api.nfe.io/v1`). NFE.io has no separate sandbox host: a test company (environment
`Development`) at NFE.io issues nothing at the city hall.

```bash
blokctl connection add nfeio --name nfeio --field apiKey=<key> --field companyId=<company id> --field webhookSecret=<secret>
```

## Use it

The nodes share `nodes/v1/nfeio/lib/client.ts`, the module `nfeio/lib@1` each contract names in `uses`: eject `nodes/v1/nfeio/` whole. `examples/nfeio-issue-nfse.json` is
ejected as `workflows/v1/nfeio-issue-nfse/nfeio-issue-nfse.json`: `POST /fiscal/nfeio/nfse` for a signed-in caller
issues the invoice with the order id as its externalId and answers `{id, status}`. A webhook route passes the raw body
and `${request.headers}` to `verify-webhook` as its first step.

## Fake and tests

`fake/server.ts` stands in for `/v1/companies/:companyId/serviceinvoices` (create, read by id or externalId, PDF/XML
redirects, cancel), answering in NFE.io's shapes: the key in `Authorization`, 202 with the queued invoice, a
duplicate externalId refused with 400 "já existe", errors as `{message}`. `issue(id)`, `failIssue(id)` and
`finishCancel(id)` stand for the city hall; `locationOnly()` answers the next create with only a `Location` header;
`loseNextAnswer()` acts and then drops the connection. The NFE.io reference pages leave response bodies out, so the
fake follows the SDK documentation's field names (`flowStatus`, `flowMessage`, `number`, `checkCode`, `externalId`);
check them against a test company before production.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, key and company
```

## Example step

From `examples/nfeio-issue-nfse.json`:

```json
{
  "name": "nfse",
  "node": "nfeio/issue-nfse@1",
  "inputs": {
    "externalId": "${request.body.orderId}",
    "amountCents": "${request.body.amountCents}",
    "service": {
      "description": "${request.body.description}",
      "serviceCode": "${request.body.serviceCode}"
    },
    "customer": {
      "name": "${request.body.customer.name}",
      "document": "${request.body.customer.document}",
      "email": "${request.body.customer.email}"
    }
  },
  "connect": {
    "nfeio": "nfeio"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `nfeio/cancel@1`, `nfeio/get@1`, `nfeio/issue-nfse@1`, `nfeio/verify-webhook@1` (Plane CAT-13).
