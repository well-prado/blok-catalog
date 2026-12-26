# asaas

Charges in Brazil with Asaas (API v3, plain `fetch`, no SDK): customers, Pix, boleto and card-token charges, a Pix
charge's copia e cola and QR code, refunds, and the webhook token check.

| Node | What it does | Implements | Effects |
|---|---|---|---|
| `asaas/create-customer@1` | `POST /v3/customers`: `{name, cpfCnpj, email?, mobilePhone?, externalReference?, notificationDisabled?}` → `{customerId, name, cpfCnpj, email, externalReference}` | | `asaas.customer` |
| `asaas/create-charge@1` | `POST /v3/payments`: `{customer, billingType: PIX \| BOLETO \| CREDIT_CARD, value, dueDate, description?, externalReference?, creditCardToken?, remoteIp?}` → the charge | | `asaas.charge` |
| `asaas/get-charge@1` | `GET /v3/payments/{id}` (`chargeId` or `id`), or the oldest charge carrying exactly an `externalReference` → the charge | `payment/get@1` | none |
| `asaas/get-pix-qrcode@1` | `GET /v3/payments/{id}/pixQrCode`: `{chargeId \| id}` → `{chargeId, payload, encodedImage, expirationDate}`: the Pix copia e cola, the QR as a PNG in base64, and when it expires | | none |
| `asaas/refund-charge@1` | `POST /v3/payments/{id}/refund`: `{chargeId \| id, value? \| amountCents?, description?}` → the charge after it; no amount refunds all that is left | `payment/refund@1` | `asaas.refund` |
| `asaas/refund-charge@2` | The same refund, with `amountCents` or `full: true`: one must come. **Use this one.** | none | `asaas.refund` |
| `asaas/verify-webhook@1` | Compares the `asaas-access-token` header with `webhookToken`, in constant time: `{token}` or `{headers, rawBody}` → `{verified: true, valid: true, event}` | `payment/verify-webhook@1` | none |
| `asaas/ensure-webhook@1` | Leaves one webhook of an account at an address, however many times it runs. `{url, events, email, name?, inOrder?, webhookId?}` → `{status, webhookId}` |  | `asaas.webhook` |
| `asaas/delete-webhook@1` | Deletes a webhook by its id, or every one at a url. `{webhookId?, url?}` → `{deleted}` |  | `asaas.webhook` |

```json
{
  "name": "customer",
  "node": "asaas/create-customer@1",
  "inputs": { "name": "${request.body.name}", "cpfCnpj": "${request.body.cpfCnpj}", "notificationDisabled": true },
  "connect": { "asaas": "asaas" }
}
```

```json
{
  "name": "charge",
  "node": "asaas/create-charge@1",
  "inputs": { "customer": "${customer.customerId}", "billingType": "PIX", "value": 49.9, "dueDate": "${request.body.dueDate}" },
  "connect": { "asaas": "asaas" }
}
```

```json
{
  "name": "found",
  "node": "asaas/get-charge@1",
  "inputs": { "externalReference": "${request.body.orderId}" },
  "connect": { "asaas": "asaas" }
}
```

```json
{
  "name": "qr",
  "node": "asaas/get-pix-qrcode@1",
  "inputs": { "chargeId": "${charge.chargeId}" },
  "connect": { "asaas": "asaas" }
}
```

```json
{
  "name": "refunded",
  "node": "asaas/refund-charge@2",
  "inputs": { "id": "${request.body.chargeId}", "amountCents": 1050 },
  "connect": { "asaas": "asaas" }
}
```

```json
{
  "name": "verified",
  "node": "asaas/verify-webhook@1",
  "inputs": { "token": "${request.headers.asaas-access-token}" },
  "connect": { "asaas": "asaas" }
}
```

The charge is `{id, chargeId, provider: "asaas", customer, billingType, status, value, netValue, dueDate, externalReference, description,
invoiceUrl, bankSlipUrl, paid, deleted, refundedValue}`. `id` is `chargeId` again, as the `payment/*` interfaces
name it. `paid` is read from its confirmed or payment date;
`invoiceUrl` is Asaas's page for the payer (the Pix QR, the boleto); `bankSlipUrl` the boleto's PDF.

**Money is in reais, a decimal number, as Asaas takes it**: `49.9` is R$ 49,90. This differs from `stripe`, which takes
integer minor units. Asaas charges at least R$ 5,00. A card charge needs `creditCardToken` (from Asaas's tokenization)
and the buyer's `remoteIp`. `dueDate` is `YYYY-MM-DD`, Brasília time, not before today.

## Errors

The common codes of the catalog standard (`STANDARD.md`); the message is Asaas's `description` when it gives one.

| Code | Asaas | Did it act? | Retryable |
|---|---|---|---|
| (output) | 2xx | yes | |
| `invalid_input` | 400: a bad CPF, a past due date, a value under R$ 5,00; or no charge id given | no | no |
| `provider_rejected` | 400 `invalid_action`: a declined card, a charge that cannot be refunded; the refund of a charge nobody paid; a part of a card charge refunded on the day it was paid (Asaas takes that from the next day on) | no | no |
| `unauthorized` | 401: a wrong key, or no `apiKey` on the connection. The message never carries it | no | no |
| `forbidden` | 403 | no | no |
| `not_found` | 404: an unknown charge (or none with that `externalReference`) | no | no |
| `conflict` | 409 | no | no |
| `rate_limited` | 429; or a card refund asked seconds after the charge was confirmed (400 "Tente novamente em alguns instantes"), tried again after 5 s | no | yes |
| `upstream_unavailable` | the request never left; a 5xx; for a read, also no answer | no (a 5xx on a write: maybe, and a retried step looks before it sends) | yes |
| `timeout` | a write got no answer (a timeout, a dropped connection), or a replay cannot tell (below) | maybe: read it with `get-charge` | no |

`verify-webhook` throws `invalid_signature` for a token that does not match, and `unauthorized` when the connection
has no `webhookToken`.

Asaas takes no idempotency key, so `timeout` is never in `retryable`: a durable run does not send the step again by
itself after a write that may have acted. `rate_limited` and `upstream_unavailable` are retryable in every contract.

## Family interfaces

- `get-charge` implements `payment/get@1`: it takes `id` (the same as `chargeId`), and every charge answer carries
  `id` and `provider: "asaas"`.
- `refund-charge` implements `payment/refund@1`: it takes `id` (the same as `chargeId`, which is no longer required
  when `id` is given) and `amountCents` (centavos, turned into reais).
- `verify-webhook` implements `payment/verify-webhook@1`: it takes the request's `headers` (the token read from them
  in any case) and `rawBody` (answered parsed as `event`), and answers `valid`. Asaas signs nothing over the body: the
  token is a shared secret.
- `create-charge` does not implement `payment/charge@1`: the interface's `customer` is an object, while Asaas's is a
  customer id (`cus_...`), and the interface requires `amountCents` and `method` where this node requires `value`
  (reais), `billingType` and `dueDate`; it would not fit without changing those fields.

## Charging twice

Asaas takes no idempotency key. So, as the owner's HybridPay gateway does against the same API:

- **`create-charge`** sets `externalReference` to `ctx.stepKey` when none is given. A step that has started before
  (`ctx.stepStarts > 1`: a crash or a timeout after it began) first lists the charges carrying that reference, every
  page, and answers the one it finds without sending anything. When a full list shows none, a Pix or boleto charge is
  created (a duplicate is a QR or slip nobody pays); a **card charge is never sent again**, since an earlier one may
  still be in flight (Asaas allows 60 s for a card), and the node fails with `timeout`. A request that never
  left is tried twice more at once: it cannot have charged. After a card refusal (400) the node looks once more
  before calling it refused. `tests/asaas.test.ts` loses the first answer after Asaas charged the card and proves the
  replay answers that charge and sends no second one.
- **`create-customer`** does the same with the customer's `externalReference`; a duplicate customer charges nobody,
  so a full list that shows none creates it.
- **`refund-charge`** sends only on the step's first start, with `description` set to `ctx.stepKey` when none is
  given. A later start reads the charge and answers it when a refund carrying that description is there; Asaas keeps
  it on Pix refunds but not on card refunds, so otherwise it fails with `timeout` and sends nothing.

Give your own `externalReference` (an order id) when the app needs to find the charge again by it.

## The webhook registers itself

`ensure-webhook` leaves one webhook at the address, whether it runs once or a hundred times. The connection's webhookToken comes back in each notice's asaas-access-token header. A queue Asaas stopped after failures goes on. An account holds 10 webhooks.

```json
{"name": "webhook", "node": "asaas/ensure-webhook@1", "inputs": {"url": "${env.BLOK_PUBLIC_URL}/hooks/asaas", "events": ["PAYMENT_RECEIVED"], "email": "ops@example.com", "webhookId": "${kept.rows.0.webhook_id}"}, "connect": {"asaas": "asaas"}}
```

Keep the `webhookId` in a table, one row for each environment, and give the id back on the next run: a new domain then moves the same
webhook, and a preview makes one of its own instead of taking production's. Any other webhook at the same url is deleted: the address
is this step's alone. The recipe `service-webhooks` has the table, the hourly check and the run at publish.

## Connection

`asaas`, provider `asaas`:

- `apiKey`: the account's key, `$aact_...`. Sent only in the `access_token` header.
- `webhookToken`: the token set on the Asaas webhook (32 to 255 characters). Only `verify-webhook` reads it.
- `apiBase` (optional): default `https://api.asaas.com/v3` (production). A sandbox key needs
  `https://api-sandbox.asaas.com/v3`. The tests point it at the fake.

```bash
blokctl connection add asaas --name asaas --field apiKey=<key> --field webhookToken=<token> \
  --field apiBase=https://api-sandbox.asaas.com/v3
```

## Use it

The nodes share `nodes/v1/asaas/lib/client.ts`: eject `nodes/v1/asaas/` whole. `examples/asaas-pix-charge.json` is
ejected as `workflows/v1/asaas-pix-charge/asaas-pix-charge.json`: `POST /asaas/pix` for a signed-in caller makes the
customer, then the Pix charge, and answers its `invoiceUrl`. It passes `blokctl check`. A webhook route passes
`${request.headers.asaas-access-token}` to `verify-webhook` as its first step and maps `invalid_signature` to 401.

## Fake and tests

`fake/server.ts` stands in for `/v3/customers`, `/v3/payments` (list, read, create), `/v3/payments/{id}/pixQrCode`
and `/v3/payments/{id}/refund`,
answering as the sandbox was seen to (HybridPay's notes, 2026-12): the R$ 5,00 minimum, a past due date refused, a
declined card as `invalid_action`, a 404 with no body, a card refund entry without its description. Card token
`tok_fake_ok` charges, `tok_fake_declined` is refused; `POST /__fake/payments/{id}/pay` stands for the payer paying a
Pix or boleto. `loseNextAnswer()` lets it act and then drop the connection; a test scripts 429, 5xx or a drop.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key, to bind as apiBase and apiKey
```

## Refunding a part, or everything

An amount that never arrived refunds nothing. In `asaas/refund-charge@1` it is optional and leaving it out refunds everything, so a
misspelled template (`${request.body.amuont}`) gives the whole sale back with no error. `asaas/refund-charge@2` takes `amountCents`,
or `"full": true` for all that is left; with neither, or with both, it is `invalid_input` and nothing is sent.
`asaas/refund-charge@1` keeps working as it was. `asaas/refund-charge@2` implements `payment/refund@2` (BLOK 3.0.0-beta.33 or newer), which a step may name in its place.

## Changelog

- 0.5.1 (CAT-98): a card refund that Asaas refuses because the charge was confirmed seconds ago ("Tente novamente em
  alguns instantes") is `rate_limited`, tried again after 5 s, in `asaas/refund-charge@1` and `@2`. It was
  `provider_rejected`, and the refund was never made. Both list `rate_limited` in `nothingDone`, so the retry sends.
  The refund of a charge nobody paid is `provider_rejected` with the real Asaas too; it came out as `invalid_input`.
- 0.5.0 (CAT-88): `asaas/refund-charge@2` implements `payment/refund@2`.
- 0.4.0 (CAT-87): `asaas/refund-charge@2` refuses a refund with no amount unless the step says `"full": true`. `asaas/refund-charge@1` is unchanged.
- 0.3.0: `asaas/get-pix-qrcode@1`, the Pix copia e cola (`payload`) and QR (`encodedImage`, a PNG in base64) of a
  charge, so a checkout shows them in its own page instead of sending the payer to `invoiceUrl` (CAT-30, for the
  `pix-checkout` recipe). The fake answers `/v3/payments/{id}/pixQrCode`.

- 0.2.0: the catalog standard v1. Errors are the common codes: `asaas_refused` became `invalid_input`, or
  `provider_rejected` for Asaas's `invalid_action` (a declined card, a refund refused); `asaas_unauthorized` became
  `unauthorized` (401) or `forbidden` (403); `asaas_not_found` became `not_found`; `asaas_rate_limited` became
  `rate_limited`; `asaas_unreachable` became `upstream_unavailable`; `asaas_maybe_acted` became `timeout` (no longer
  retryable on `create-charge`, since Asaas takes no idempotency key), or `upstream_unavailable` for a 5xx;
  `asaas_bad_signature` became `invalid_signature`. A connection without `apiKey` or `webhookToken` fails with
  `unauthorized`. `get-charge`, `refund-charge` and `verify-webhook` implement `payment/get@1`,
  `payment/refund@1` and `payment/verify-webhook@1` (new `id`, `amountCents`, `headers`, `rawBody` inputs; `id`,
  `provider`, `valid`, `event` outputs). A `<node>.test.json` beside each contract.
- 0.1.0: `asaas/create-customer@1`, `asaas/create-charge@1`, `asaas/get-charge@1`, `asaas/refund-charge@1`,
  `asaas/verify-webhook@1`.
