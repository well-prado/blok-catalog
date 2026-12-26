# paddle

Sells SaaS with Paddle Billing as merchant of record (Paddle is the seller: it charges, collects and remits sales tax
and VAT, and handles chargebacks), over its REST API (plain `fetch`, no SDK; `Paddle-Version: 1`).

| Node | What it does | Effects |
|---|---|---|
| `paddle/create-transaction@1` | `POST /transactions`: `{items: [{priceId, quantity?}], customerId?, addressId?, discountId?, currency?, reference?, checkoutUrl?}` → `{outcome, id, status, checkoutUrl, customerId, currency, totalCents}`. The buyer pays at `checkoutUrl` (Paddle.js) | `paddle.transaction` |
| `paddle/get-subscription@1` | `GET /subscriptions/{id}` → `{id, status, customerId, currency, nextBilledAt, canceledAt, currentPeriod, scheduledChange, items}` | none |
| `paddle/cancel-subscription@1` | `POST /subscriptions/{id}/cancel`: `{id, effectiveFrom: next_billing_period (default) \| immediately}` → the subscription | `paddle.subscription` |
| `paddle/verify-webhook@1` (implements `payment/verify-webhook@1`) | Checks `Paddle-Signature`: `{headers, rawBody, toleranceSeconds?}` → `{valid: true, event, eventId?, type?, occurredAt?, notificationId?, objectId?}` | none |

Prices and their amounts live in Paddle's catalog; `totalCents` is `details.totals.grand_total` (a string of minor
units in Paddle's answer, read strictly; anything else is `null`).

## Creating twice

Paddle takes no idempotency key. `create-transaction` stores `ctx.stepKey` in `custom_data.blok_step_key`, and a step
that has started before (`ctx.stepStarts > 1`) lists the newest transactions (the customer's, when `customerId` is
given; up to 4 pages of 50) looking for it:

- found: answered with `outcome: "found"`, nothing sent;
- the list read to its end without it: the first start never made one, so it is created (`outcome: "created"`);
- the list longer than that: nothing is sent and the answer is `outcome: "maybe_sent"` with every other field `null`.
  Find it by `custom_data.blok_step_key` (the `transaction.created` webhook carries it) before starting another.

A transaction is a checkout the buyer still has to pay, so a duplicate never charges anyone by itself; the check keeps
the books clean. `upstream_unavailable` (5xx, a dropped answer) is retryable because the retry runs that check;
`timeout` is not (Paddle may still be working on the first request while the retry reads).

`cancel-subscription` on a step that has started before reads the subscription first: already canceled (or, for
`next_billing_period`, a cancel already scheduled) it answers it and sends nothing. A cancel sent twice can do no harm
but a `conflict`, so `timeout` is retryable there.

## Errors

| Code | Paddle | Retryable |
|---|---|---|
| `invalid_input` | 400 (`bad_request` with the fields it names), `addressId` without `customerId` | no |
| `unauthorized` | no `apiKey` (or `webhookSecret`), 401 | no |
| `invalid_signature` | a webhook whose `Paddle-Signature` is missing, does not match or has a `ts` outside the tolerance | no |
| `forbidden` | 403: the key lacks the permission | no |
| `not_found` | 404: an unknown price, customer or subscription | no |
| `conflict` | 409, or a 400 about the subscription's state (`subscription_update_when_canceled`, `subscription_locked_*`) | no |
| `rate_limited` | 429 | yes |
| `upstream_unavailable` | 5xx, a 2xx without a body, refused or dropped connection, DNS | yes |
| `timeout` | no answer in `timeoutMs` (10 s) | reads and cancel: yes; create: no |

## Webhooks

`Paddle-Signature: ts=<unix>;h1=<hex>`: an HMAC-SHA256 of `<ts>:<raw body>` under the notification destination's secret
(`pdl_ntfset_...`), compared in constant time with every `h1` (more than one while a secret rotates), and `ts` within
`toleranceSeconds`. The default is 300 s, as the catalog asks; Paddle's SDKs use 5 s, so pass `toleranceSeconds: 5`
when your clock is in sync. `rawBody` must be the raw body, not a parsed object; `headers` is the request's headers
(`Paddle-Signature` matched in any case). Anything that does not verify is `invalid_signature`.

## payment/* interfaces

`verify-webhook@1` implements `payment/verify-webhook@1`. `create-transaction@1` does not implement `payment/charge@1`:
it sells catalog prices (`priceId`), not an amount, and Paddle charges at checkout as the merchant of record.
`get-subscription@1` reads a subscription, not a payment, so it is not `payment/get@1`. Paddle refunds are adjustments
(`POST /adjustments`), not in this connector yet.

## Connection

`paddle`, provider `paddle`: `apiKey` (secret), `webhookSecret` (for `verify-webhook`), `sandbox` (`true` for
`sandbox-api.paddle.com`; default live `api.paddle.com`), `apiBase` and `timeoutMs` (optional).

```bash
blokctl connection add paddle --name paddle --field apiKey=<pdl_..._apikey_...> --field webhookSecret=<pdl_ntfset_...> --field sandbox=true
```

## Use it

Eject `nodes/v1/paddle/` whole (the nodes share `lib/client.ts`). `examples/paddle-checkout.json` is ejected as
`workflows/v1/paddle-checkout/paddle-checkout.json`: `POST /paddle/checkout` for a signed-in caller, answering the
`checkoutUrl`.

## Fake and tests

`fake/server.ts` stands in for `/transactions` (create, list newest first with `after`) and `/subscriptions/{id}`
(get, cancel), with Paddle's error shapes; `addSubscription()` seeds one. It does not tax, discount or convert
currencies (the total is the prices' sum). Tests script a 429, 5xx, a dropped connection and a silent server.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key
```

## Example step

From `examples/paddle-checkout.json`:

```json
{
  "name": "txn",
  "node": "paddle/create-transaction@1",
  "inputs": {
    "items": [
      {
        "priceId": "${request.body.priceId}",
        "quantity": 1
      }
    ],
    "reference": "${auth.subject}"
  },
  "connect": {
    "paddle": "paddle"
  }
}
```

## Changelog

- 0.1.3 (2026-12-26): a wrong API key is `unauthorized`: Paddle answers it with a 403, which was read as `forbidden` (seen on the sandbox, CAT-33).
- 0.1.0 (2026-12-20): first version, with `paddle/cancel-subscription@1`, `paddle/create-transaction@1`, `paddle/get-subscription@1`, `paddle/verify-webhook@1` (Plane CAT-12).
