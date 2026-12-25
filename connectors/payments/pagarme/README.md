# pagarme

Charges in Brazil with Pagar.me (Core API v5, `https://api.pagar.me/core/v5`, plain `fetch`, no SDK), behind the
catalog's `payment/*` interfaces, so an app can move between Pagar.me, Efí and other PSPs without rewriting its
workflows. **Amounts are integer cents in and out** (`4990` is R$ 49,90), as Pagar.me takes them.

| Node | Implements | What it does | Effects |
|---|---|---|---|
| `pagarme/create-order@1` | `payment/charge@1` | `POST /orders`: one item, one charge by `pix`, `boleto` or `card` (a `cardToken`) → the charge | `pagarme.charge` |
| `pagarme/get-charge@1` | `payment/get@1` | `GET /charges/{id}` → the charge | none |
| `pagarme/refund@1` | `payment/refund@1` | `DELETE /charges/{id}`, all that is left or `amountCents` → the charge after it | `pagarme.refund` |
| `pagarme/refund@2` | none | The same refund, with `amountCents` or `full: true`: one must come. **Use this one.** | `pagarme.refund` |
| `pagarme/verify-webhook@1` | `payment/verify-webhook@1` | Basic auth credentials + a fresh read of the charge or order the event names | none |

The charge is `{id, orderId, code, status, provider ("pagarme"), providerStatus, method, amountCents, paidCents, refundedCents, currency, pix,
boleto, card}`: `pix` is `{copyPaste, qrCode (image URL), expiresAt}`, `boleto` `{line, url, pdf, dueAt}`, `card`
`{brand, lastFour, acquirerMessage}`, each `null` for the other methods. `status` is the family's:
`pending`, `processing`, `paid`, `partially_refunded`, `refunded`, `canceled` (cancelled before any payment), `failed`,
`chargeback`; Pagar.me's own status stays in `providerStatus` (`overpaid` and `underpaid` count as `paid`: read
`paidCents`).

What Pagar.me asks of the customer (checked before anything is sent, `invalid_input`): always `name`, `email` and a
CPF or CNPJ `document`; Pix also a Brazilian `phone` (`+5511999998888`); boleto also an `address`
(`{line1, zipCode, city, state}`); card a `cardToken` from Pagar.me's tokenization (never raw card data).

## Errors

Only the catalog's common codes. `rate_limited`, `upstream_unavailable` and `timeout` are `retryable` on every node.

| Code | Pagar.me |
|---|---|
| `invalid_input` | 400, 422 (the message lists Pagar.me's field errors); or refused locally before sending |
| `unauthorized` | 401 (a wrong key; the message never carries it), no `secretKey`; in `verify-webhook`, no webhook credentials set where they are needed |
| `invalid_signature` | `verify-webhook`: the `Authorization` header does not carry the webhook credentials (missing, wrong, repeated) |
| `forbidden` | 403: blocked by the account's IP or domain allowlist |
| `not_found` | 404: an unknown charge or order (in `verify-webhook`, an event naming a charge that does not exist: forged) |
| `conflict` | 409; `refund` of a charge already canceled or failed |
| `provider_rejected` | a card the issuer refused (Pagar.me answers 200 with the charge `failed`; the message is the acquirer's) and 412 |
| `rate_limited` | 429 |
| `upstream_unavailable` | 5xx, a refused or dropped connection, an answer that is not JSON |
| `timeout` | no answer in 10 s (40 s for a card order) |

## Charging twice

- **`create-order`** sends `ctx.stepKey` as `Idempotency-Key` (the header Pagar.me's official SDKs send on
  `createOrder`; a repeated key gets the first answer back) and sets the order `code` to your `code`, else to
  `ctx.stepKey` (hashed to `blk_<48 hex>` when it is longer than Pagar.me's 52 characters). A step that has started
  before (`ctx.stepStarts > 1`) first lists orders by that `code` (`GET /orders?code=`, documented) and answers the
  oldest one it finds without sending anything; only when none is listed does it send, with the same key. So a
  timeout or a dropped answer after Pagar.me charged never charges again, and `upstream_unavailable` and `timeout` are
  safe to retry. `tests/pagarme.test.ts` loses the answer after a card was charged and proves the replay answers that
  charge with no second order.
- **`refund`** reads the charge first. On a first start an amount above what is left is refused before anything is
  sent; on a later start a charge already fully canceled is answered as is, and otherwise the `DELETE` goes with the
  same `Idempotency-Key`, so a lost answer to a partial refund is not refunded twice (tested). A `DELETE` on a charge
  not yet paid cancels it (`status: canceled`).

The API reference does not spell out how long Pagar.me keeps an idempotency key; the order-code lookup is what the
create path relies on when a step restarts.

## Webhooks

Pagar.me v5 does not sign its webhooks: its docs describe no signature header, and there is no HMAC to check. So
`verify-webhook` trusts a webhook in two ways, both on by default:

1. **Credentials.** In the Pagar.me dashboard, set a user and password (Basic auth) on the webhook and bind them as the
   connection's `webhookUser` and `webhookPassword`. The request's `Authorization` header (`headers.authorization`,
   any case) must then carry exactly them (compared in constant time); a mismatch is `invalid_signature`. Serve the
   webhook route only over HTTPS.
2. **A fresh read (`confirm`, default `true`).** The charge (`charge.*` events) or order (`order.*`) named by
   `data.id` is read again with the secret key, and `payments` is built from that read, never from the payload. A
   forged event can only name a real charge, and then only shows its true state; an id that does not exist is
   `not_found`.

With `confirm: false` the credentials are required (else `unauthorized`), and `payments` is the payload's own data,
marked `confirmed: false`. An event that names no charge or order (`customer.created`) has nothing to read again: it
is answered (`confirmed: false`, `payments: []`) only when the credentials matched.

Input and output follow `payment/verify-webhook@1`: pass the request's `headers` and the body as `rawBody` (its text,
or the parsed object: no signature covers its bytes, so `${request.body}` serves). It answers `valid: true` and
`event: {id, type}` (`hook_...`, `charge.paid`), plus `confirmed`, `hookId` and `payments` (each charge's `id`,
`orderId`, `status`, `providerStatus`, `method`, `amountCents`, `paidCents`, `refundedCents`):

```json
{ "name": "hook", "node": "pagarme/verify-webhook@1",
  "inputs": { "headers": "${request.headers}", "rawBody": "${request.body}" },
  "connect": { "pagarme": "pagarme" } }
```

Pagar.me also publishes the IP ranges it calls from (docs, "Segurança"); an allowlist at the edge adds to the above.

## Connection

`pagarme`, provider `pagarme`:

- `secretKey`: `sk_...` (`sk_test_...` for the test environment, same host). Only in the `Authorization` header.
- `apiBase` (optional): default `https://api.pagar.me/core/v5`. The tests point it at the fake.
- `webhookUser`, `webhookPassword` (optional): the webhook's Basic auth credentials; only `verify-webhook` reads them.

```bash
blokctl connection add pagarme --name pagarme --field secretKey=<sk_test_...> \
  --field webhookUser=<user> --field webhookPassword=<password>
```

## Use it

The nodes share `nodes/v1/pagarme/lib/client.ts`: eject `nodes/v1/pagarme/` whole. `examples/pagarme-pix-order.json` is
ejected as `workflows/v1/pagarme-pix-order/pagarme-pix-order.json`: `POST /pagarme/pix` for a signed-in caller makes the
Pix charge and answers its copy-paste code and QR.

## Fake and tests

`fake/server.ts` stands in for `/core/v5/orders` (create, list by `code`, read) and `/core/v5/charges/{id}` (read,
`DELETE`), in Pagar.me's documented shapes: Basic auth, cents, `{message, errors}` on a 422, a refused card as an HTTP
200 order whose charge is `failed`, a repeated `Idempotency-Key` answered with the first answer. Card token
`token_fake_ok` is captured, `token_fake_declined` refused; `POST /__fake/charges/{id}/pay` stands for the payer paying
a Pix or boleto. `loseNextAnswer(n)` acts and then drops the connection; a test scripts 4xx, 429, 5xx or a drop.
The fake does not model Pagar.me's antifraud, split rules or the asynchronous Pix refund (`pending_refund` stays as
answered). Each node's `<name>.test.json` (the cases `blokctl test` runs, no network) also runs in `bun test`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key, to bind as apiBase and secretKey
```

## Refunding a part, or everything

An amount that never arrived refunds nothing. In `pagarme/refund@1` it is optional and leaving it out refunds everything, so a
misspelled template (`${request.body.amuont}`) gives the whole sale back with no error. `pagarme/refund@2` takes `amountCents`,
or `"full": true` for all that is left; with neither, or with both, it is `invalid_input` and nothing is sent.
`pagarme/refund@1` keeps working as it was. `pagarme/refund@2` implements `payment/refund@2` (BLOK 3.0.0-beta.33 or newer), which a step may name in its place.

## Changelog

- 0.3.0 (CAT-88): `pagarme/refund@2` implements `payment/refund@2`.
- 0.2.0 (CAT-87): `pagarme/refund@2` refuses a refund with no amount unless the step says `"full": true`. `pagarme/refund@1` is unchanged.
- 0.1.0 (2026-12-20): first version, with `pagarme/create-order@1`, `pagarme/get-charge@1`, `pagarme/refund@1`, `pagarme/verify-webhook@1` (Plane CAT-11).
