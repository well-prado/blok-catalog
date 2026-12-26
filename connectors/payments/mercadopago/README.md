# mercadopago

Payments in Brazil with Mercado Pago (plain `fetch`, no SDK): Pix, boleto and tokenized card payments, refunds,
Checkout Pro preferences, and the webhook signature check. Every write sends `ctx.stepKey` as `X-Idempotency-Key`, so a
retried or replayed step answers what the first start made and never charges or refunds twice.

| Node | What it does | Effects | Implements |
|---|---|---|---|
| `mercadopago/create-payment@1` | `POST /v1/payments`: Pix, boleto or card → the payment | `payment.charge` | `payment/charge@1` |
| `mercadopago/get-payment@1` | `GET /v1/payments/{id}` → the payment | none | `payment/get@1` |
| `mercadopago/refund@1` | `POST /v1/payments/{id}/refunds`: all that is left, or `amountCents` of it | `payment.refund` | `payment/refund@1` |
| `mercadopago/refund@2` | The same refund, with `amountCents` or `full: true`: one must come. **Use this one.** | `payment.refund` | none |
| `mercadopago/create-preference@1` | `POST /checkout/preferences` (Checkout Pro) → `{id, initPoint, sandboxInitPoint, externalReference}` | `payment.checkout` | |
| `mercadopago/verify-webhook@1` | Checks `x-signature` / `x-request-id` → the event | none | `payment/verify-webhook@1` |

## Money is in whole cents

Every amount the nodes take or answer is an integer number of cents: `amountCents: 1999` is R$ 19,99. The nodes turn
it into Mercado Pago's decimal `transaction_amount` digit by digit (`1999` → `19.99`, `10` → `0.1`), never by a float
multiplication, and read answers back the same way. A fraction of a cent, zero or a negative amount is `invalid_input`
before any request. Mercado Pago Brazil charges in BRL only; `currency`, when given, must be `BRL`.

## The payment

`create-payment` and `get-payment` answer the same shape:

```
{ id, status, provider: "mercadopago", providerStatusDetail, amountCents, refundedCents, paymentMethodId,
  paymentTypeId, externalReference, dateCreated, dateApproved, pix?, boleto?, checkoutUrl? }
```

- `status` is Mercado Pago's own: `pending`, `approved`, `authorized`, `in_process`, `in_mediation`, `rejected`,
  `cancelled`, `refunded`, `charged_back`. `providerStatusDetail` is its `status_detail` (`accredited`,
  `pending_waiting_transfer`, `cc_rejected_insufficient_amount`, ...).
- **A declined card is not an error**: Mercado Pago answers 201 with `status: "rejected"`, and so does the node. Branch
  on `status` in the workflow.
- `pix`: `{copyPaste, qrCode, expiresAt}`: `point_of_interaction.transaction_data.qr_code` (copia e cola),
  `qr_code_base64` (a PNG) and `date_of_expiration`. `checkoutUrl` is Mercado Pago's ticket page for the payer.
- `boleto`: `{line, url, barcode, expiresAt}`: the linha digitável (`transaction_details.digitable_line`, else
  `barcode.content`) and the boleto page (`transaction_details.external_resource_url`).

### Pix

```json
{
  "name": "pay",
  "node": "mercadopago/create-payment@1",
  "inputs": {
    "amountCents": 1999,
    "method": "pix",
    "customer": { "email": "${request.body.email}" },
    "description": "Pedido 123",
    "externalReference": "order-123",
    "notificationUrl": "https://shop.example/webhooks/mercadopago"
  },
  "connect": { "mercadopago": "mercadopago" }
}
```

### Boleto

`paymentMethodId` defaults to `bolbradesco`. Mercado Pago asks a boleto's payer for a name, a CPF or CNPJ and an
address. `dueDate` `YYYY-MM-DD` is the end of that day in Brasília (`T23:59:59.000-03:00`); an ISO date-time with its
zone goes as given (Pix takes it too).

```json
{
  "name": "pay",
  "node": "mercadopago/create-payment@1",
  "inputs": {
    "amountCents": 15000,
    "method": "boleto",
    "dueDate": "2027-01-10",
    "customer": {
      "email": "ana@example.com",
      "firstName": "Ana",
      "lastName": "Souza",
      "document": { "type": "CPF", "number": "12345678909" },
      "address": { "zipCode": "01310100", "streetName": "Av. Paulista", "streetNumber": "1000", "neighborhood": "Bela Vista", "city": "São Paulo", "federalUnit": "SP" }
    }
  },
  "connect": { "mercadopago": "mercadopago" }
}
```

### Card

The browser tokenizes the card with Mercado Pago's card form (the card never reaches the app) and posts the token,
the brand (`paymentMethodId`), the issuer and the installments it chose.

```json
{
  "name": "pay",
  "node": "mercadopago/create-payment@1",
  "inputs": {
    "amountCents": "${request.body.amountCents}",
    "method": "card",
    "cardToken": "${request.body.token}",
    "paymentMethodId": "${request.body.paymentMethodId}",
    "issuerId": "${request.body.issuerId}",
    "installments": "${request.body.installments}",
    "customer": { "email": "${request.body.email}", "document": { "type": "CPF", "number": "${request.body.cpf}" } }
  },
  "connect": { "mercadopago": "mercadopago" }
}
```

### Read, refund

```json
{ "name": "payment", "node": "mercadopago/get-payment@1", "inputs": { "id": "${pay.id}" }, "connect": { "mercadopago": "mercadopago" } }
```

```json
{ "name": "refund", "node": "mercadopago/refund@2", "inputs": { "id": "${request.body.paymentId}", "amountCents": 500 }, "connect": { "mercadopago": "mercadopago" } }
```

`refund` answers `{id, status, provider, paymentId, amountCents, dateCreated}`: `id` is the refund's. `full: true`
in place of `amountCents` refunds all that is left.

### Checkout Pro

```json
{
  "name": "checkout",
  "node": "mercadopago/create-preference@1",
  "inputs": {
    "items": [{ "title": "Camiseta", "quantity": 2, "unitPriceCents": 4990 }],
    "payer": { "email": "${request.body.email}" },
    "backUrls": { "success": "https://shop.example/ok", "failure": "https://shop.example/fail", "pending": "https://shop.example/wait" },
    "autoReturn": "approved",
    "notificationUrl": "https://shop.example/webhooks/mercadopago",
    "externalReference": "order-123"
  },
  "connect": { "mercadopago": "mercadopago" }
}
```

Send the buyer to `initPoint` (`sandboxInitPoint` with a test account's token). The payment it makes reaches you by
the webhook; read it with `get-payment`.

### Webhook

```json
{
  "name": "verify",
  "node": "mercadopago/verify-webhook@1",
  "inputs": { "headers": "${request.headers}", "rawBody": "${request.body}", "query": "${request.query}", "maxAgeSeconds": 600 },
  "connect": { "mercadopago": "mercadopago" }
}
```

Mercado Pago signs `id:<data.id>;request-id:<x-request-id>;ts:<ts>;` with the webhook's secret signature (HMAC-SHA256,
hex in `x-signature: ts=...,v1=...`). The node takes `data.id` from the query string (`?data.id=...`) or else from the
body's `data.id`, lower-cases an alphanumeric one as Mercado Pago does, leaves out a part whose value is absent,
and compares in constant time. `maxAgeSeconds` (optional) refuses a `ts` further from now than that (a `ts` in
milliseconds is read as such). Any mismatch is `invalid_signature`. It answers
`{valid: true, event, dataId, type, action, requestId, ts}` (`dataId` is `""` when the notification names no id); a notification only says that something changed, so read
the payment with `get-payment` before acting on it. The signature does not cover the body, so `rawBody` may be the raw
text or the parsed object.

## Charging twice

- `create-payment`, `refund` and `create-preference` send `ctx.stepKey` as `X-Idempotency-Key`. Mercado Pago answers
  the same request with the same key with what the first one made, so a durable run's retry or a replay after a crash
  charges or refunds once. `tests/mercadopago.test.ts` loses the answer after the fake charged and proves the retry
  answers that payment and makes no second one.
- That is why `timeout` (no answer, a dropped connection, a 2xx without a readable body: it may have acted) is in
  `retryable` for these nodes.
- **Outside a run** (no `ctx.stepKey`, e.g. a direct call) the node makes up a fresh key (`blok-<uuid>`) for each call,
  so a caller's own retry is not protected. Call it from a workflow run.
- The same key with another body is refused by Mercado Pago (`conflict`): a step whose input changed between retries.
- A preference charges nothing by itself; if Mercado Pago ever ignored the key on `/checkout/preferences`, a retry
  would make a second, unused preference, never a second payment.

## Errors

| Code | Mercado Pago | Retryable |
|---|---|---|
| `invalid_input` | 400/422 (its `message` and each `cause` description), or a check before sending (cents, card without token, BRL only, `dueDate`, payment id) | no |
| `unauthorized` | 401: the access token is wrong or expired (the message never carries it) | no |
| `forbidden` | 403 | no |
| `not_found` | 404: no such payment (`get-payment`, `refund`) | no |
| `conflict` | 409: the idempotency key was used with another request, or the state does not allow it | no |
| `rate_limited` | 429 | yes |
| `upstream_unavailable` | 5xx, or the request never left (connection refused, DNS) | yes |
| `timeout` | no answer in time / lost answer on a write (it may have acted) or on a read | yes (the key makes it safe) |
| `invalid_signature` | `verify-webhook` only | no |

A rejected card is not here: it is a payment with `status: "rejected"`.

## Connection

```
blokctl connection add mercadopago --name mercadopago --field accessToken=TEST-... --field webhookSecret=...
```

| Field | |
|---|---|
| `accessToken` | The account's access token, `TEST-...` or `APP_USR-...` (secret). |
| `webhookSecret` | Optional. The webhook's secret signature (Your integrations → Webhooks). Only `verify-webhook` reads it. |
| `apiBase` | Optional. Default `https://api.mercadopago.com`; tests point it at the fake. |

## Tests

`bun test connectors/payments/mercadopago` runs `tests/mercadopago.test.ts` against `fake/server.ts` (payments,
refunds, preferences and Mercado Pago's idempotency-key behaviour). Each node's `<node>.test.json` holds the cases that
need no network (validation, signatures, the outage path), which `bun test scripts/` and `blokctl test` run.
`bun fake/server.ts` runs the fake alone.

## Refunding a part, or everything

An amount that never arrived refunds nothing. In `mercadopago/refund@1` it is optional and leaving it out refunds everything, so a
misspelled template (`${request.body.amuont}`) gives the whole sale back with no error. `mercadopago/refund@2` takes `amountCents`,
or `"full": true` for all that is left; with neither, or with both, it is `invalid_input` and nothing is sent.
`mercadopago/refund@1` keeps working as it was. `mercadopago/refund@2` implements `payment/refund@2` (BLOK 3.0.0-beta.33 or newer), which a step may name in its place.

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add mercadopago --name mercadopago-app --field clientId=... --field clientSecret=...
blokctl connection connect mercadopago --connector mercadopago
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. A token lasts 180 days and is renewed before that. To take payments for several sellers,
each one signs in: that is one account for each.

## Changelog

- 0.3.1: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.3.0 (CAT-88): `mercadopago/refund@2` implements `payment/refund@2`.
- 0.2.0 (CAT-87): `mercadopago/refund@2` refuses a refund with no amount unless the step says `"full": true`. `mercadopago/refund@1` is unchanged.
- 0.1.0: first version: `create-payment@1` (Pix, boleto, card), `get-payment@1`, `refund@1`, `create-preference@1`,
  `verify-webhook@1`, implementing `payment/charge@1`, `payment/get@1`, `payment/refund@1`,
  `payment/verify-webhook@1`.
