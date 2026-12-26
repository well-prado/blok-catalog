# stripe

Takes payments with Stripe over its REST API (plain `fetch`, form-encoded bodies, no SDK).

| Node | What it does | Implements | Effects |
|---|---|---|---|
| `stripe/create-customer@1` | `POST /v1/customers`: `{email?, name?, phone?, description?, metadata?}` → `{customerId, email, name, created}` | | `stripe.customer` |
| `stripe/create-payment-intent@1` | `POST /v1/payment_intents`: `{amount, currency, customer?, description?, metadata?, automaticPaymentMethods?}` → `{paymentIntentId, status, amount, currency, clientSecret, customer}`. The browser confirms it with `clientSecret` (Stripe.js) | | `stripe.payment_intent` |
| `stripe/refund@1` | `POST /v1/refunds`: `{paymentIntent \| charge \| id, amount? \| amountCents?, reason?, metadata?}` → `{id, refundId, status, provider, amount, currency, paymentIntent, charge}`; no amount refunds all that is left | `payment/refund@1` | `stripe.refund` |
| `stripe/refund@2` | The same refund, with `amountCents` or `full: true`: one must come. **Use this one.** | none | `stripe.refund` |
| `stripe/verify-webhook@1` | Checks `Stripe-Signature`: `{payload, signature}` or `{headers, rawBody}`, `toleranceSeconds?` → `{verified, valid, event, eventId, type, created, livemode, objectId}` | `payment/verify-webhook@1` | none |
| `stripe/create-checkout-session@1` | Makes a page hosted by Stripe where a customer pays once, subscribes, or saves a card. `{mode, items?, successUrl, cancelUrl?, customer?, customerEmail?, currency?, clientReferenceId?, allowPromotionCodes?, trialDays?, expiresAt?, metadata?}` → `{sessionId, url, expiresAt}` |  | `stripe.checkout` |
| `stripe/find-customers@1` | Lists customers, the newest first, or the ones with an email. `{email?, limit?, cursor?}` → `{customers, nextCursor}` |  | none |
| `stripe/create-subscription@1` | Subscribes a customer to one or more prices. `{customer, items, trialDays?, paymentMethod?, paymentBehavior?, sendInvoiceDays?, metadata?}` → `{subscriptionId, status, customer, items, currentPeriodEnd, cancelAtPeriodEnd, trialEnd}` |  | `stripe.subscription` |
| `stripe/get-subscription@1` | Reads a subscription: its status, what it is for, and when the paid period ends. `{subscriptionId}` → `{subscriptionId, status, customer, items, currentPeriodEnd, cancelAtPeriodEnd, trialEnd}` |  | none |
| `stripe/cancel-subscription@1` | Ends a subscription, now or when the paid period does, or takes back an end that has not come. `{subscriptionId, when, refundUnused?, invoiceNow?}` → `{subscriptionId, status, customer, items, currentPeriodEnd, cancelAtPeriodEnd, trialEnd}` |  | `stripe.subscription` |
| `stripe/create-invoice@1` | Bills a customer: makes an invoice with its lines and makes it final. Stripe charges the customer's card, or emails the invoice when daysUntilDue is given. `{customer, items, daysUntilDue?, description?, metadata?}` → `{invoiceId, number, status, amountDue, currency, url, pdf}` |  | `stripe.invoice` |
| `stripe/list-invoices@1` | Lists invoices, the newest first, of a customer or with a status. `{customer?, subscription?, status?, limit?, cursor?}` → `{invoices, nextCursor}` |  | none |
| `stripe/get-payment@1` | Reads a payment (a PaymentIntent) and where it stands. `{paymentIntentId}` → `{paymentIntentId, status, amount, amountReceived, currency, customer, description, metadata, created}` |  | none |
| `stripe/list-payments@1` | Lists payments, the newest first, of a customer or in a stretch of time. `{customer?, createdFrom?, createdUntil?, limit?, cursor?}` → `{payments, nextCursor}` |  | none |
| `stripe/create-portal-session@1` | Makes a link where a customer sees their invoices, changes card or cancels, hosted by Stripe. `{customer, returnUrl}` → `{url}` |  | `stripe.portal` |
| `stripe/ensure-webhook@1` | Leaves one webhook of an account at an address, however many times it runs. `{url, events, connect?, apiVersion?, renew?, webhookId?, aad?}` → `{status, webhookId, secretSealed}` |  | `stripe.webhook` |
| `stripe/delete-webhook@1` | Deletes a webhook by its id, or every one at a url. `{webhookId?, url?}` → `{deleted}` |  | `stripe.webhook` |

```json
{
  "name": "customer",
  "node": "stripe/create-customer@1",
  "inputs": { "email": "${request.body.email}", "metadata": { "user": "${auth.subject}" } },
  "connect": { "stripe": "stripe" }
}
```

```json
{
  "name": "intent",
  "node": "stripe/create-payment-intent@1",
  "inputs": { "amount": "${request.body.amount}", "currency": "brl", "customer": "${customer.customerId}" },
  "connect": { "stripe": "stripe" }
}
```

```json
{
  "name": "refunded",
  "node": "stripe/refund@2",
  "inputs": { "id": "${request.body.paymentIntentId}", "amountCents": 1500, "reason": "requested_by_customer" },
  "connect": { "stripe": "stripe" }
}
```

```json
{
  "name": "event",
  "node": "stripe/verify-webhook@1",
  "inputs": { "headers": "${request.body.delivery.headers}", "rawBody": "${request.body.delivery.rawBody}" },
  "connect": { "stripe": "stripe" }
}
```

**Money is an integer in the currency's minor units**: `4990` with `brl` is R$ 49,90; `1000` with `usd` is $10.00
(zero-decimal currencies such as `jpy` count whole units, as Stripe does).

## Errors

The common codes of the catalog standard (`STANDARD.md`). Every write answers one of these ways:

| Code | Stripe | Did it act? | Retryable |
|---|---|---|---|
| (output) | 2xx | yes | |
| `invalid_input` | 400 and other 4xx: an amount under the minimum, more than is left to refund; the message is Stripe's, with its `code` | no | no |
| `provider_rejected` | 402 or a `card_error` (`card_declined`, with the decline code) | no | no |
| `unauthorized` | 401: a wrong key, or no `secretKey` on the connection. The message never carries the key, not even the masked part Stripe echoes | no | no |
| `forbidden` | 403: a restricted key without this permission | no | no |
| `not_found` | 404, or `resource_missing` (an unknown customer, PaymentIntent or charge) | no | no |
| `conflict` | `idempotency_error`: the step's key was used with other parameters | no | no |
| `rate_limited` | 429 | no | yes |
| `upstream_unavailable` | the request never left (connection refused, DNS), or a 5xx (which may have acted: the retry replays it) | no, or maybe | yes |
| `timeout` | no answer in time, a dropped connection, a cut answer, a 409 (the same key still running) | maybe | yes: the same key replays the answer |

`verify-webhook` throws `invalid_signature`: no or a malformed header, a timestamp further than `toleranceSeconds`
(300) from now, or no `v1` that matches; and `unauthorized` when the connection has no `webhookSecret`.

## Family interfaces

- `stripe/refund@1` implements `payment/refund@1`: it also takes `id` (a `pi_...` PaymentIntent or a `ch_...` charge)
  and `amountCents` (the same as `amount`), and answers `id` (the refund's) and `provider: "stripe"`.
- `stripe/verify-webhook@1` implements `payment/verify-webhook@1`: it also takes the request's `headers` (reading
  `Stripe-Signature` in any case) and `rawBody`, and answers `valid` and the parsed `event`.
- `stripe/create-payment-intent@1` does not implement `payment/charge@1`: the interface's `customer` is an object and
  its `amountCents` and `method` are required, while this node takes `customer` as a Stripe id and requires `amount`
  and `currency`, and it creates a PaymentIntent the browser confirms rather than a charge. There is no
  `stripe/get-charge` node for `payment/get@1` yet.

## Charging twice

Every write sends `ctx.stepKey` as Stripe's `Idempotency-Key`. A step retried or replayed after a crash or a
`timeout` sends the same key with the same parameters, and Stripe answers the object the first request
made: one PaymentIntent, one refund, one customer (`tests/stripe.test.ts` loses the first answer after Stripe acted and
proves the retry gets the same PaymentIntent). The same key with other parameters is Stripe's `idempotency_error`
(`conflict`). Outside a run (`ctx.stepKey` null) no key is sent. Stripe keeps keys for 24 hours.

## The webhook registers itself

`ensure-webhook` leaves one webhook at the address, whether it runs once or a hundred times. Stripe gives the signing secret once, when the endpoint is made: it comes encrypted in secretSealed. An endpoint of this url whose webhookId is not given is made again, since its secret is lost.

```json
{"name": "webhook", "node": "stripe/ensure-webhook@1", "inputs": {"url": "${env.BLOK_PUBLIC_URL}/hooks/stripe", "events": ["checkout.session.completed"], "webhookId": "${kept.rows.0.webhook_id}"}, "connect": {"stripe": "stripe", "key": "webhook-key"}}
```

Keep the `webhookId` and `secretSealed` in a table, one row for each environment, and give the id back on the next run: a new domain then moves the same
webhook, and a preview makes one of its own instead of taking production's. Any other webhook at the same url is deleted: the address
is this step's alone. The recipe `service-webhooks` has the table, the hourly check and the run at publish.

## Connection

`stripe`, provider `stripe`:

- `secretKey`: `sk_test_...`, `sk_live_...` or a restricted `rk_...`. Sent only in the `Authorization` header.
- `webhookSecret`: the endpoint's signing secret, `whsec_...`. Only `verify-webhook` reads it.
- `apiBase` (optional): default `https://api.stripe.com`; the tests point it at the fake.

```bash
blokctl connection add stripe --name stripe --field secretKey=<sk_...> --field webhookSecret=<whsec_...>
```

## Webhooks

The signature is over the body exactly as it arrived, so `payload` (or `rawBody`) must be the raw text, not a parsed object. A BLOK
`http` trigger can check the same signature itself before any step runs (`"signature": {"scheme": "stripe", ...}`);
use this node when the raw body reaches you another way (a queue job, a stored delivery).

## Use it

The nodes share `nodes/v1/stripe/lib/client.ts`: eject `nodes/v1/stripe/` whole. `examples/stripe-checkout.json` is
ejected as `workflows/v1/stripe-checkout/stripe-checkout.json`: `POST /stripe/checkout` for a signed-in caller, with an
idempotency key and a rate limit, answering the `clientSecret`. It passes `blokctl check`.

## Fake and tests

`fake/server.ts` stands in for `/v1/customers`, `/v1/payment_intents` (and `/{id}/confirm` with Stripe's test payment
methods `pm_card_visa` and `pm_card_chargeDeclined`, a 402) and `/v1/refunds`, with Stripe's idempotency rules, its
minimum amounts and its error shapes. `loseNextAnswer()` lets it act and then drop the connection; a test scripts 409,
429, 5xx or a drop before acting.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key, to bind as apiBase and secretKey
```

## More steps

```json
{ "name": "createCheckoutSession", "node": "stripe/create-checkout-session@1", "inputs": { "mode": "payment", "items": [ { "name": "Course", "amount": 9900, "currency": "BRL" } ], "successUrl": "https://example.com/ok", "clientReferenceId": "order-42" }, "connect": { "stripe": "stripe" } }
```

```json
{ "name": "findCustomers", "node": "stripe/find-customers@1", "inputs": { "email": "ana@example.com" }, "connect": { "stripe": "stripe" } }
```

```json
{ "name": "createSubscription", "node": "stripe/create-subscription@1", "inputs": { "customer": "cus_1", "items": [ { "price": "price_1", "quantity": 2 } ], "trialDays": 7 }, "connect": { "stripe": "stripe" } }
```

```json
{ "name": "getSubscription", "node": "stripe/get-subscription@1", "inputs": { "subscriptionId": "sub_1" }, "connect": { "stripe": "stripe" } }
```

```json
{ "name": "cancelSubscription", "node": "stripe/cancel-subscription@1", "inputs": { "subscriptionId": "sub_1", "when": "now" }, "connect": { "stripe": "stripe" } }
```

```json
{ "name": "createInvoice", "node": "stripe/create-invoice@1", "inputs": { "customer": "cus_1", "items": [ { "description": "Work", "amount": 5000, "currency": "brl" } ], "daysUntilDue": 7 }, "connect": { "stripe": "stripe" } }
```

```json
{ "name": "listInvoices", "node": "stripe/list-invoices@1", "inputs": { "customer": "cus_1", "status": "open" }, "connect": { "stripe": "stripe" } }
```

```json
{ "name": "getPayment", "node": "stripe/get-payment@1", "inputs": { "paymentIntentId": "pi_1" }, "connect": { "stripe": "stripe" } }
```

```json
{ "name": "listPayments", "node": "stripe/list-payments@1", "inputs": { "createdFrom": 1700000000 }, "connect": { "stripe": "stripe" } }
```

```json
{ "name": "createPortalSession", "node": "stripe/create-portal-session@1", "inputs": { "customer": "cus_1", "returnUrl": "https://example.com" }, "connect": { "stripe": "stripe" } }
```

## Refunding a part, or everything

An amount that never arrived refunds nothing. In `stripe/refund@1` it is optional and leaving it out refunds everything, so a
misspelled template (`${request.body.amuont}`) gives the whole sale back with no error. `stripe/refund@2` takes `amountCents`,
or `"full": true` for all that is left; with neither, or with both, it is `invalid_input` and nothing is sent.
`stripe/refund@1` keeps working as it was. `stripe/refund@2` implements `payment/refund@2` (BLOK 3.0.0-beta.33 or newer), which a step may name in its place.

## Changelog

- 0.5.0 (CAT-88): `stripe/refund@2` implements `payment/refund@2`.
- 0.4.0 (CAT-87): `stripe/refund@2` refuses a refund with no amount unless the step says `"full": true`. `stripe/refund@1` is unchanged.
- 0.3.0: `stripe/create-checkout-session@1`, `stripe/find-customers@1`, `stripe/create-subscription@1`, `stripe/get-subscription@1`, `stripe/cancel-subscription@1`, `stripe/create-invoice@1`, `stripe/list-invoices@1`, `stripe/get-payment@1`, `stripe/list-payments@1` and `stripe/create-portal-session@1`. A 429 that names a wait gives it to BLOK.
- 0.2.0: the catalog standard v1. Errors are the common codes: `stripe_refused` became `invalid_input`,
  `provider_rejected` (402, card errors) or `conflict` (`idempotency_error`); `stripe_unauthorized` became
  `unauthorized` or `forbidden`; `stripe_not_found` became `not_found`; `stripe_rate_limited` became `rate_limited`;
  `stripe_unreachable` became `upstream_unavailable`; `stripe_maybe_acted` became `timeout` (retryable, since every
  write sends `ctx.stepKey` as the Idempotency-Key), or `upstream_unavailable` for a 5xx; `stripe_bad_signature`
  became `invalid_signature`. A connection without `secretKey` or `webhookSecret` fails with `unauthorized`.
  `refund` implements `payment/refund@1` (new `id`, `amountCents` inputs, `id`, `provider` outputs);
  `verify-webhook` implements `payment/verify-webhook@1` (new `headers`, `rawBody` inputs, `valid`, `event`
  outputs). A `<node>.test.json` beside each contract.
- 0.1.0: `stripe/create-customer@1`, `stripe/create-payment-intent@1`, `stripe/refund@1`, `stripe/verify-webhook@1`.
