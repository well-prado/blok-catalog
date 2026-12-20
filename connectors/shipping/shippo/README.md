# shippo

Rates shipments across carriers and buys labels on Shippo (USPS, UPS, FedEx, DHL and the carrier accounts you connect).
Money comes out in integer hundredths of the rate's currency (`priceCents` with `currency`), never a float.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `shippo/quote@1` | `POST /shipments` (`async: false`): `{from, to, parcels: [{length, width, height, distanceUnit, weight, massUnit}], carrierAccounts?}` → `{shipmentId, quotes: [{rateId, carrier, service, serviceToken, priceCents, currency, deliveryDays}], messages}` | `invalid_input` (bad address or parcel, a 400, a shipment in status ERROR), `unauthorized` (401), `forbidden` (403), `not_found` (404), `quota_exceeded` (402), `rate_limited` (429), `upstream_unavailable` (5xx, no answer, a dropped connection), `timeout` | `shippo.read` |
| `shippo/buy-label@1` | `GET /rates/{rateId}`, then `POST /transactions` (`async: false`): `{rateId, labelFileType?, reference?}` → `{status: "bought" \| "queued" \| "maybe_bought", rateId, metadata, transactionId, trackingNumber, trackingUrl, labelUrl, priceCents, currency}` | the above and `provider_rejected` (the carrier refused: transaction status ERROR) | `shippo.write` |

`quote` makes a Shippo shipment object to get its rates. It costs nothing and can be made again, so the node counts as a
read (`shippo.read`, and `timeout` is retryable). `messages` says why a carrier gave no rate.

## Connection

`shippo`, provider `shippo`:

- `apiToken`: a Shippo API token, sent as `Authorization: ShippoToken <token>`. A `shippo_test_...` token buys test
  labels for free. Never in an error message.
- `apiBase` (optional): the fake in tests. Default `https://api.goshippo.com`.

```bash
blokctl connection add shippo --name shippo --field apiToken=<shippo_live_...>
```

## Buying spends money: how buy-label stays safe

`buy-label` **charges the Shippo account** for the label. Shippo documents no idempotency key for transactions, so:

- **A step that has started before** (`ctx.stepStarts` > 1: a crash or timeout after it began) buys nothing and answers
  `{"status": "maybe_bought", "rateId", "metadata"}`.
- Every transaction carries `metadata` = `reference`, else `ctx.stepKey` (up to 100 characters), to find it in the Shippo
  dashboard or the transactions list before buying again.
- The rate is read first (`GET /rates/{id}`): an unknown rate is `not_found` and nothing is bought; it also gives the
  price.
- **The purchase gets no answer or a 5xx**: the label may have been bought. The node answers
  `{"status": "maybe_bought", ...}` with the price, **not an error**, so the workflow can reconcile.
- The carrier refuses (transaction `status: "ERROR"`, nothing charged): `provider_rejected` in the carrier's words.
- Shippo still making the label (`QUEUED`/`WAITING`): `{"status": "queued", "transactionId"}`; read the transaction later.

`timeout` on the purchase is not retryable; `upstream_unavailable` and `rate_limited` are, and their retry answers
`maybe_bought` without buying, by the rule above. The example route sets `"idempotency": { "required": true }`.

## Use it

- `examples/shippo-quote.json` → `workflows/v1/shippo-quote/shippo-quote.json`: `POST /shipping/shippo/quote`.
- `examples/shippo-buy-label.json` → `workflows/v1/shippo-buy-label/shippo-buy-label.json`: `POST /shipping/shippo/labels`,
  with an Idempotency-Key required and a rate limit, as a route that moves money must.

Both are for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is `/shipments`, `/rates/{id}` and `/transactions` on `kit/fake-http.ts`: a shipment gets two USPS
rates and a FedEx message, a purchase answers SUCCESS with tracking and label (or ERROR for one rate the carrier
refuses), and `charged` counts labels bought. A wrong token is 401 `Invalid token.`, an unknown rate 404. A test scripts
400, 402, 403, 429, 5xx, QUEUED or a dropped connection. `tests/cases.test.ts` runs each node's `<name>.test.json` too.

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
    "node": "shippo/buy-label@1",
    "inputs": {
      "rateId": "${request.body.rateId}",
      "reference": "${request.body.orderId}"
    },
    "connect": {
      "shippo": "shippo"
    }
  },
  {
    "name": "quote",
    "node": "shippo/quote@1",
    "inputs": {
      "from": "${request.body.from}",
      "to": "${request.body.to}",
      "parcels": "${request.body.parcels}"
    },
    "connect": {
      "shippo": "shippo"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- `shippo/quote@1` and `shippo/buy-label@1`: multi-carrier rates and label purchase on Shippo, money in integer cents.
