# stripe

Takes payments with Stripe over its REST API (plain `fetch`, form-encoded bodies, no SDK).

| Node | What it does | Effects |
|---|---|---|
| `stripe/create-customer@1` | `POST /v1/customers`: `{email?, name?, phone?, description?, metadata?}` → `{customerId, email, name, created}` | `stripe.customer` |
| `stripe/create-payment-intent@1` | `POST /v1/payment_intents`: `{amount, currency, customer?, description?, metadata?, automaticPaymentMethods?}` → `{paymentIntentId, status, amount, currency, clientSecret, customer}`. The browser confirms it with `clientSecret` (Stripe.js) | `stripe.payment_intent` |
| `stripe/refund@1` | `POST /v1/refunds`: `{paymentIntent \| charge, amount?, reason?, metadata?}` → `{refundId, status, amount, currency, paymentIntent, charge}`; no `amount` refunds all that is left | `stripe.refund` |
| `stripe/verify-webhook@1` | Checks `Stripe-Signature`: `{payload, signature, toleranceSeconds?}` → `{verified: true, eventId, type, created, livemode, objectId}` | none |

**Money is an integer in the currency's minor units**: `4990` with `brl` is R$ 49,90; `1000` with `usd` is $10.00
(zero-decimal currencies such as `jpy` count whole units, as Stripe does).

## Errors

Every write answers one of five ways; the codes say which:

| Code | Stripe | Did it act? |
|---|---|---|
| (output) | 2xx | yes |
| `stripe_refused` | 400, 402 (`card_declined`, with the decline code), any other 4xx; the message is Stripe's, with its `code`/`decline_code` | no |
| `stripe_unauthorized` | 401, 403: a wrong or restricted key. The message never carries the key, not even the masked part Stripe echoes | no |
| `stripe_not_found` | 404, or `resource_missing` (an unknown customer, PaymentIntent or charge) | no |
| `stripe_rate_limited` | 429 | no |
| `stripe_unreachable` | the request never left (connection refused, DNS) | no |
| `stripe_maybe_acted` | a 5xx, a timeout, a dropped connection, a 409 (the same key still running) | maybe: retry the step |

`verify-webhook` throws only `stripe_bad_signature`: no or a malformed header, a timestamp further than
`toleranceSeconds` (300) from now, or no `v1` that matches.

## Charging twice

Every write sends `ctx.stepKey` as Stripe's `Idempotency-Key`. A step retried or replayed after a crash, a timeout or a
`stripe_maybe_acted` sends the same key with the same parameters, and Stripe answers the object the first request
made: one PaymentIntent, one refund, one customer (`tests/stripe.test.ts` loses the first answer after Stripe acted and
proves the retry gets the same PaymentIntent). The same key with other parameters is Stripe's `idempotency_error`
(`stripe_refused`). Outside a run (`ctx.stepKey` null) no key is sent. Stripe keeps keys for 24 hours.

## Connection

`stripe`, provider `stripe`:

- `secretKey`: `sk_test_...`, `sk_live_...` or a restricted `rk_...`. Sent only in the `Authorization` header.
- `webhookSecret`: the endpoint's signing secret, `whsec_...`. Only `verify-webhook` reads it.
- `apiBase` (optional): default `https://api.stripe.com`; the tests point it at the fake.

```bash
blokctl connection add stripe --name stripe --field secretKey=<sk_...> --field webhookSecret=<whsec_...>
```

## Webhooks

The signature is over the body exactly as it arrived, so `payload` must be the raw text, not a parsed object. A BLOK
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
