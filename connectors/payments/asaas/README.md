# asaas

Charges in Brazil with Asaas (API v3, plain `fetch`, no SDK): customers, Pix, boleto and card-token charges, refunds,
and the webhook token check.

| Node | What it does | Effects |
|---|---|---|
| `asaas/create-customer@1` | `POST /v3/customers`: `{name, cpfCnpj, email?, mobilePhone?, externalReference?, notificationDisabled?}` → `{customerId, name, cpfCnpj, email, externalReference}` | `asaas.customer` |
| `asaas/create-charge@1` | `POST /v3/payments`: `{customer, billingType: PIX \| BOLETO \| CREDIT_CARD, value, dueDate, description?, externalReference?, creditCardToken?, remoteIp?}` → the charge | `asaas.charge` |
| `asaas/get-charge@1` | `GET /v3/payments/{id}`, or the oldest charge carrying exactly an `externalReference` → the charge | none |
| `asaas/refund-charge@1` | `POST /v3/payments/{id}/refund`: `{chargeId, value?, description?}` → the charge after it; no `value` refunds all that is left | `asaas.refund` |
| `asaas/verify-webhook@1` | Compares the `asaas-access-token` header with `webhookToken`, in constant time: `{token}` → `{verified: true}` | none |

The charge is `{chargeId, customer, billingType, status, value, netValue, dueDate, externalReference, description,
invoiceUrl, bankSlipUrl, paid, deleted, refundedValue}`. `paid` is read from its confirmed or payment date;
`invoiceUrl` is Asaas's page for the payer (the Pix QR, the boleto); `bankSlipUrl` the boleto's PDF.

**Money is in reais, a decimal number, as Asaas takes it**: `49.9` is R$ 49,90. This differs from `stripe`, which takes
integer minor units. Asaas charges at least R$ 5,00. A card charge needs `creditCardToken` (from Asaas's tokenization)
and the buyer's `remoteIp`. `dueDate` is `YYYY-MM-DD`, Brasília time, not before today.

## Errors

| Code | Asaas | Did it act? |
|---|---|---|
| (output) | 2xx | yes |
| `asaas_refused` | 400 and other 4xx: a declined card, a bad CPF, a past due date; the message is Asaas's `description` | no |
| `asaas_unauthorized` | 401, 403: a wrong key. The message never carries it | no |
| `asaas_not_found` | 404: an unknown charge (or none with that `externalReference`) | no |
| `asaas_rate_limited` | 429 | no |
| `asaas_unreachable` | the request never left; for a read, also no answer | no |
| `asaas_maybe_acted` | a write got a 5xx, a timeout or a dropped connection, or a replay cannot tell (below) | maybe: read it with `get-charge` |

`verify-webhook` throws only `asaas_bad_signature`.

`asaas_rate_limited` and `asaas_unreachable` are `retryable` in every contract: nothing was done, so a durable run
(a queue job, a run with effects) tries the step again with backoff. `create-charge` also lists `asaas_maybe_acted`,
since its retry looks the charge up by `externalReference` first and never sends a card charge twice (below).

## Charging twice

Asaas takes no idempotency key. So, as the owner's HybridPay gateway does against the same API:

- **`create-charge`** sets `externalReference` to `ctx.stepKey` when none is given. A step that has started before
  (`ctx.stepStarts > 1`: a crash or a timeout after it began) first lists the charges carrying that reference, every
  page, and answers the one it finds without sending anything. When a full list shows none, a Pix or boleto charge is
  created (a duplicate is a QR or slip nobody pays); a **card charge is never sent again**, since an earlier one may
  still be in flight (Asaas allows 60 s for a card), and the node fails with `asaas_maybe_acted`. A request that never
  left is tried twice more at once: it cannot have charged. After a card refusal (400) the node looks once more
  before calling it refused. `tests/asaas.test.ts` loses the first answer after Asaas charged the card and proves the
  replay answers that charge and sends no second one.
- **`create-customer`** does the same with the customer's `externalReference`; a duplicate customer charges nobody,
  so a full list that shows none creates it.
- **`refund-charge`** sends only on the step's first start, with `description` set to `ctx.stepKey` when none is
  given. A later start reads the charge and answers it when a refund carrying that description is there; Asaas keeps
  it on Pix refunds but not on card refunds, so otherwise it fails with `asaas_maybe_acted` and sends nothing.

Give your own `externalReference` (an order id) when the app needs to find the charge again by it.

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
`${request.headers.asaas-access-token}` to `verify-webhook` as its first step.

## Fake and tests

`fake/server.ts` stands in for `/v3/customers`, `/v3/payments` (list, read, create) and `/v3/payments/{id}/refund`,
answering as the sandbox was seen to (HybridPay's notes, 2026-12): the R$ 5,00 minimum, a past due date refused, a
declined card as `invalid_action`, a 404 with no body, a card refund entry without its description. Card token
`tok_fake_ok` charges, `tok_fake_declined` is refused; `POST /__fake/payments/{id}/pay` stands for the payer paying a
Pix or boleto. `loseNextAnswer()` lets it act and then drop the connection; a test scripts 429, 5xx or a drop.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key, to bind as apiBase and apiKey
```
