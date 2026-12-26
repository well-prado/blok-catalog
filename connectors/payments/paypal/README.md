# paypal

Takes global payments with PayPal over its REST API (Orders v2 and Payments v2; plain `fetch`, no SDK).

| Node | What it does | Effects |
|---|---|---|
| `paypal/create-order@1` | `POST /v2/checkout/orders`, intent `CAPTURE`: `{amountCents, currency, description?, referenceId?, customId?, invoiceId?, returnUrl?, cancelUrl?, brandName?}` → `{id, status, approveUrl, amountCents, currency}`. The buyer approves at `approveUrl`; nothing is charged yet | `paypal.order` |
| `paypal/capture-order@1` | `POST /v2/checkout/orders/{id}/capture`: `{orderId}` → `{orderId, status, captureId, captureStatus, amountCents, currency}`. The money moves here | `paypal.capture` |
| `paypal/refund@1` (implements `payment/refund@1`) | `POST /v2/payments/captures/{id}/refund`: `{id (capture id), amountCents?, currency?, noteToPayer?, invoiceId?}` → `{id, status, provider: "paypal", captureId, amountCents, currency}`; no `amountCents` refunds what is left | `paypal.refund` |
| `paypal/refund@2` | The same refund, with `amountCents` or `full: true`: one must come. **Use this one.** | `paypal.refund` |
| `paypal/verify-webhook@1` (implements `payment/verify-webhook@1`) | `POST /v1/notifications/verify-webhook-signature`: `{headers, rawBody, toleranceSeconds?}` → `{valid: true, event, eventId?, type?, resourceId?, createdAt?}` | none |
| `paypal/ensure-webhook@1` | Leaves one webhook of the REST app at an address, however many times it runs. `{url, events, webhookId?}` → `{status, webhookId}` | `paypal.webhook` |
| `paypal/delete-webhook@1` | Deletes a webhook by its id, or every one at a url. `{webhookId?, url?}` → `{deleted}` | `paypal.webhook` |

## Money

`amountCents` is an integer in the currency's ISO 4217 minor units, turned into PayPal's decimal string by string
arithmetic, never floats: `4990` USD is `"49.90"`, `1` is `"0.01"`. `JPY` has no minor unit (`1500` is ¥1500).
`HUF` and `TWD` have cents in ISO but PayPal takes no decimals there: `150000` HUF is `"1500"`, and an amount that is
not a whole forint or dollar (`150050`) is `invalid_input` before anything is sent. An amount PayPal answers in a shape
it should not comes back as `null`, never as a guess.

## Charging twice

Every write sends `ctx.stepKey` as `PayPal-Request-Id` (a key over 108 characters becomes `blok-<sha256>`; outside a run
a fresh UUID). A step retried or replayed after a crash, a timeout, a 5xx or a dropped answer sends the same id and
PayPal answers the first result: one order, one capture, one refund (`tests/paypal.test.ts` loses the answer after
PayPal acted and proves the retry gets the same object). So `timeout` and `upstream_unavailable` are retryable here.

## The token

`client_credentials` against `/v1/oauth2/token` with Basic auth, asked once per connection (base, clientId and a digest
of the secret) and kept in the worker until a minute before `expires_in`; concurrent first calls share one request, and
a failed request is not kept. A cached token PayPal refuses (401) is dropped and the request sent once more with a new
token and the same `PayPal-Request-Id`; a 401 on a fresh token is `unauthorized`.

## Errors

| Code | PayPal | Retryable |
|---|---|---|
| `invalid_input` | 400 (`INVALID_REQUEST`), an amount PayPal cannot take, a refund amount without currency (`refund@1`) | no |
| `unauthorized` | no `clientId`/`clientSecret` (or `webhookId`), the token refused | no |
| `invalid_signature` | a webhook that does not verify: a missing `PAYPAL-*` header, a stale transmission time, PayPal's `FAILURE` | no |
| `forbidden` | 403 (`NOT_AUTHORIZED`, `PERMISSION_DENIED`) | no |
| `not_found` | 404 (`RESOURCE_NOT_FOUND`): an unknown order or capture | no |
| `conflict` | 409, or a 422 about state: `ORDER_NOT_APPROVED`, `ORDER_ALREADY_CAPTURED`, `CAPTURE_FULLY_REFUNDED`, `DUPLICATE_INVOICE_ID`, ... | no |
| `provider_rejected` | any other 422 (`INSTRUMENT_DECLINED`, `REFUND_AMOUNT_EXCEEDED`, `PAYEE_ACCOUNT_RESTRICTED`, ...), or a capture answered `DECLINED` | no |
| `rate_limited` | 429 | yes |
| `upstream_unavailable` | 5xx, a 2xx without the object, refused or dropped connection, DNS | yes |
| `timeout` | no answer in `timeoutMs` (10 s) | yes (the request id makes it safe) |

The message carries PayPal's `name`, `issue` and description; never a credential, a token or the request.

## Webhooks

PayPal signs with a certificate that only its own endpoint checks, so `verify-webhook` asks it, with the connection's
`webhookId`, the `PAYPAL-TRANSMISSION-ID`, `-TIME`, `-SIG`, `PAYPAL-CERT-URL` and `PAYPAL-AUTH-ALGO` headers (read from
`headers` in any case) and the event spliced in byte for byte as it arrived (`rawBody` must be the raw body). Before asking, it
refuses a missing header and a `PAYPAL-TRANSMISSION-TIME` further than `toleranceSeconds` (300) from now (PayPal signs
that time); those and `FAILURE` are `invalid_signature`. A 404/409/422 from the verify endpoint (an unknown webhook id) is `invalid_input`.

## payment/* interfaces

`refund@1` and `verify-webhook@1` implement `payment/refund@1` and `payment/verify-webhook@1` (`{id, amountCents?,
currency?}` → `{id, status, provider}`; `{headers, rawBody}` → `{valid, event}`).
`create-order@1` does not implement `payment/charge@1`: a charge is money taken (card) or a payable the provider settles
on its own (pix, boleto), while a PayPal order takes nothing until the buyer approves it and the app captures it. A
workflow written against `payment/charge@1` would never call `capture-order`, so it would never be paid.

## The webhook registers itself

`ensure-webhook` leaves one webhook at the address, whether it runs once or a hundred times. PayPal gives no secret: keep the webhookId and give it to paypal/verify-webhook@1.

```json
{"name": "webhook", "node": "paypal/ensure-webhook@1", "inputs": {"url": "${env.BLOK_PUBLIC_URL}/hooks/paypal", "events": ["PAYMENT.CAPTURE.COMPLETED"], "webhookId": "${kept.rows.0.webhook_id}"}, "connect": {"paypal": "paypal"}}
```

Keep the `webhookId` in a table, one row for each environment, and give the id back on the next run: a new domain then moves the same
webhook, and a preview makes one of its own instead of taking production's. Any other webhook at the same url is deleted: the address
is this step's alone. The recipe `service-webhooks` has the table, the hourly check and the run at publish.

## Connection

`paypal`, provider `paypal`: `clientId`, `clientSecret` (secret), `webhookId` (for `verify-webhook`), `sandbox`
(`true` for `api-m.sandbox.paypal.com`; default live `api-m.paypal.com`), `apiBase` and `timeoutMs` (optional).

```bash
blokctl connection add paypal --name paypal --field clientId=<id> --field clientSecret=<secret> --field webhookId=<WH-...> --field sandbox=true
```

## Use it

The nodes share `nodes/v1/paypal/lib/client.ts`: eject `nodes/v1/paypal/` whole. `examples/paypal-checkout.json` is
ejected as `workflows/v1/paypal-checkout/paypal-checkout.json`: `POST /paypal/checkout` for a signed-in caller, with an
idempotency key and a rate limit, answering the `approveUrl`.

## Fake and tests

`fake/server.ts` stands in for the token endpoint, orders (create, capture once approved: `approve(id)` plays the
buyer), refunds and the webhook check, with PayPal's request-id replay and error shapes. The webhook check uses a
digest in place of PayPal's RSA signature (`fakeTransmissionSig`). It cannot reproduce PayPal's real certificate check,
a PENDING capture or a 409 by itself; tests script those, a 429, a 5xx and dropped connections.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and credentials
```

## Example step

From `examples/paypal-checkout.json`:

```json
{
  "name": "order",
  "node": "paypal/create-order@1",
  "inputs": {
    "amountCents": "${request.body.amountCents}",
    "currency": "${request.body.currency}",
    "customId": "${request.body.orderId}",
    "returnUrl": "${request.body.returnUrl}",
    "cancelUrl": "${request.body.cancelUrl}"
  },
  "connect": {
    "paypal": "paypal"
  }
}
```

## Refunding a part, or everything

An amount that never arrived refunds nothing. In `paypal/refund@1` it is optional and leaving it out refunds everything, so a
misspelled template (`${request.body.amuont}`) gives the whole sale back with no error. `paypal/refund@2` takes `amountCents`,
or `"full": true` for all that is left; with neither, or with both, it is `invalid_input` and nothing is sent.
`paypal/refund@1` keeps working as it was. `paypal/refund@2` implements `payment/refund@2` (BLOK 3.0.0-beta.33 or newer), which a step may name in its place.

## Changelog

- 0.3.0 (CAT-88): `paypal/refund@2` implements `payment/refund@2` and, without `currency`, refunds a part in the capture's own currency, which it reads first.
- 0.2.0 (CAT-87): `paypal/refund@2` refuses a refund with no amount unless the step says `"full": true`. `paypal/refund@1` is unchanged.
- 0.1.0 (2026-12-20): first version, with `paypal/capture-order@1`, `paypal/create-order@1`, `paypal/refund@1`, `paypal/verify-webhook@1` (Plane CAT-12).
