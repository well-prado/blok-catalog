# melhorenvio

Quotes freight, buys labels and tracks shipments on Melhor Envio (API v2), which resells Correios, Jadlog, Loggi, J&T,
LATAM Cargo and others. Weights in grams, sizes in centimetres, money in integer cents (`priceCents`, `currency: "BRL"`):
no float ever leaves a node.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `melhorenvio/quote@1` | `POST /api/v2/me/shipment/calculate`: `{from: {postalCode}, to: {postalCode}, package? \| products?, insuranceValueCents?, receipt?, ownHand?, services?}` → `{quotes: [{serviceId, carrier, service, priceCents, currency, deliveryDays, error?}]}` | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `rate_limited`, `upstream_unavailable`, `timeout` | `melhorenvio.read` |
| `melhorenvio/buy-label@1` | cart → checkout → generate → print: `{serviceId, agencyId?, from, to, volumes, products?, insuranceValueCents?, receipt?, ownHand?, nonCommercial?, invoiceKey?, reference?}` → `{status: "generated" \| "paid" \| "maybe_bought", tag, orderId, protocol, purchaseId, priceCents, currency, labelUrl?}` | the above and `provider_rejected` (checkout refused: not enough balance…) | `melhorenvio.write` |
| `melhorenvio/track@1` | `POST /api/v2/me/shipment/tracking`: `{orderIds}` → `{shipments: [{orderId, status, protocol, tracking, melhorenvioTracking, createdAt, paidAt, generatedAt, postedAt, deliveredAt, canceledAt, expiredAt}], notFound}` | as quote | `melhorenvio.read` |

A quote entry with `error` is a service that cannot take this shipment (no price then). `retryable`: `rate_limited`,
`upstream_unavailable` and, for the two reads, `timeout`.

## Connection

`melhorenvio`, provider `melhorenvio`:

- `token`: an access token of your Melhor Envio app (OAuth2) with the `shipping-calculate`, `cart-write`,
  `shipping-checkout`, `shipping-generate`, `shipping-print` and `shipping-tracking` scopes. Bearer; never in an error.
- `userAgent`: Melhor Envio refuses a request without `User-Agent: <App name> (<technical contact email>)`. Required.
- `apiBase` (optional): `https://sandbox.melhorenvio.com.br` for the sandbox, or the fake. Default
  `https://melhorenvio.com.br`.

```bash
blokctl connection add melhorenvio --name melhorenvio --field token=<token> --field "userAgent=Minha Loja (dev@minhaloja.com.br)"
```

## Buying spends money: how buy-label stays safe

`buy-label` pays the label **from the Melhor Envio account's balance**. Melhor Envio takes no idempotency key, so:

- **A step that has started before** (`ctx.stepStarts` > 1: a crash or timeout after it began) buys nothing and answers
  `{"status": "maybe_bought", "tag"}`. Every order carries the tag (`reference`, else `ctx.stepKey`) to find it in the
  panel before buying again.
- **The cart** costs nothing: an error there (`invalid_input`, `rate_limited`, `upstream_unavailable`, …) says
  "nothing was paid".
- **Checkout** spends the balance. If it is refused (not enough balance, the order not in the cart) the node throws
  `provider_rejected` and the order stays unpaid in the cart. If it gets no answer or a 5xx, it may have charged: the
  node answers `{"status": "maybe_bought", "orderId", "tag"}`, **not an error**, so the order id reaches the workflow;
  check it with `melhorenvio/track@1` (status `released` means paid) before buying again.
- **Once paid**, a failed generate answers `{"status": "paid", "orderId", ...}` (generate it in the panel or later), and
  a failed print answers `generated` without `labelUrl`. Neither is an error: the money is spent and the ids must reach
  the caller.

`timeout` (no answer from the cart) is not retryable; `upstream_unavailable` and `rate_limited` are, and their retry
answers `maybe_bought` without buying, by the rule above. The example route sets `"idempotency": { "required": true }`.

## Use it

- `examples/melhorenvio-quote.json` → `workflows/v1/melhorenvio-quote/melhorenvio-quote.json`: `POST /shipping/quote`,
  from the store's CEP (`BLOK_PUBLIC_STORE_CEP`) to the buyer's.
- `examples/melhorenvio-buy-label.json` → `workflows/v1/melhorenvio-buy-label/melhorenvio-buy-label.json`:
  `POST /shipping/labels`, with an Idempotency-Key required and a rate limit, as a route that moves money must.
- `examples/melhorenvio-track.json` → `workflows/v1/melhorenvio-track/melhorenvio-track.json`: `POST /shipping/track`.

All three are for a signed-in caller, rate limited, every error code given a status, and pass `blokctl check`.

## Fake and tests

`fake/server.ts` is the six endpoints on `kit/fake-http.ts`, with an account balance: calculate answers three services
(one with `error`, and one object when one service is asked), the cart makes an order, checkout spends the balance or
answers 422 `Saldo insuficiente`, generate needs a paid order, tracking answers what it knows. A wrong token is 401
`Unauthenticated.`, no User-Agent with an email 403. A test scripts 403, 404, 422, 429, 5xx or a dropped connection at
each step of a purchase. `tests/cases.test.ts` runs each node's `<name>.test.json` too.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "label",
    "node": "melhorenvio/buy-label@1",
    "inputs": {
      "serviceId": "${request.body.serviceId}",
      "from": "${request.body.from}",
      "to": "${request.body.to}",
      "volumes": "${request.body.volumes}",
      "products": "${request.body.products}",
      "nonCommercial": true,
      "reference": "${request.body.orderId}"
    },
    "connect": {
      "melhorenvio": "melhorenvio"
    }
  },
  {
    "name": "quote",
    "node": "melhorenvio/quote@1",
    "inputs": {
      "from": {
        "postalCode": "${env.BLOK_PUBLIC_STORE_CEP}"
      },
      "to": {
        "postalCode": "${request.body.postalCode}"
      },
      "package": {
        "weightGrams": "${request.body.weightGrams}",
        "heightCm": "${request.body.heightCm}",
        "widthCm": "${request.body.widthCm}",
        "lengthCm": "${request.body.lengthCm}"
      }
    },
    "connect": {
      "melhorenvio": "melhorenvio"
    }
  },
  {
    "name": "track",
    "node": "melhorenvio/track@1",
    "inputs": {
      "orderIds": "${request.body.orderIds}"
    },
    "connect": {
      "melhorenvio": "melhorenvio"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- `melhorenvio/quote@1`, `melhorenvio/buy-label@1` and `melhorenvio/track@1`: quote freight, buy a label (cart, checkout, generate, print) and track it on Melhor Envio.
