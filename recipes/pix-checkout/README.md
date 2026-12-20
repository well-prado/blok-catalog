# pix-checkout

Pix checkout on Asaas. A signed-in buyer pays an order: the route creates one Asaas Pix charge for it and answers the
Pix copia e cola and its QR code, so the app shows them on its own page; Asaas's webhook then marks the order paid,
once, however often it is delivered. No node code: `validate/br-document@1`, `time/now@1`, `db/query@1`,
`db/write@1` and the asaas connector (`create-customer`, `create-charge`, `get-pix-qrcode`, `verify-webhook`).

| Workflow | What it does |
|---|---|
| `POST /checkout/pix` | Header `Idempotency-Key` required (400 without it). `{orderId, amountCents, description, buyer: {name, document, email?}}`: checks the CPF or CNPJ (422), claims the order id (409 when it was used), makes the buyer's Asaas customer the first time (`workflows/pix/new-customer@1`, called as a step), creates the Pix charge due today (Brasília) with `externalReference` `order:<orderId>` and reads its copia e cola and QR; 201 `{orderId, status: "pending", amountCents, chargeId, copiaECola, qrCodePng, expiresAt, invoiceUrl}`. 10 a minute per user |
| `GET /checkout/pix/:id` | The caller's order: `status` (`creating`, `pending`, `paid`, `refunded`, `canceled`), the copia e cola and QR again, `paidAt`; 404 when it is not theirs |
| `POST /webhooks/asaas` | Checks `asaas-access-token` (401 otherwise); `PAYMENT_RECEIVED` or `PAYMENT_CONFIRMED` marks a pending order `paid`, `PAYMENT_REFUNDED` a paid one `refunded`, `PAYMENT_DELETED` a pending one `canceled`; answers `{received, event, changed}` (200 always, so Asaas stops resending) |

How it charges once:

- **Per request.** The route requires `Idempotency-Key` (ADR 0028): the same key answers the first request's
  result, and never runs the checkout twice. A client that retries after a network error keeps its key.
- **Per order.** The order id is the primary key of `pix_orders`, claimed before Asaas is called: another key for the
  same order is a 409 and charges nothing.
- **Per step.** The checkout is a durable run. A 429 or a 5xx from Asaas retries it in the background (the route
  answers `202 {"status": "retrying", "runId"}`, `serve --workers` finishes it, `GET /checkout/pix/:id` shows it
  pending); `asaas/create-charge@1` looks a restarted step's charge up by its `externalReference` before making one.
  A refusal that will not pass (a bad key, a refused CPF) fails the run, and the claim's `undo` frees the order id.
- **Per payment.** The webhook's `UPDATE` moves only an order in the state the event expects (`pending` to `paid`), so
  a second delivery, or both `PAYMENT_CONFIRMED` and `PAYMENT_RECEIVED`, changes nothing (`changed: 0`).

```bash
blokctl add recipe pix-checkout    # also adds the asaas connector
blokctl connection add asaas --name asaas --field apiKey='$aact_...' --field webhookToken=<32+ characters> \
  --field apiBase=https://api-sandbox.asaas.com/v3
blokctl dev --workers
```

In Asaas's webhook settings, point the payments webhook at `https://<your host>/webhooks/asaas`, with the same
`webhookToken` as its authentication token, and turn on at least `PAYMENT_RECEIVED`, `PAYMENT_CONFIRMED`,
`PAYMENT_REFUNDED` and `PAYMENT_DELETED`.

## Choices

- **Copia e cola and QR from Asaas, not `br/pix-payload@1` and `qr/generate@1`.** The charge is Asaas's dynamic Pix:
  its payload carries Asaas's own location and txid, which is how Asaas knows this payment settles this charge and
  sends the webhook. `asaas/get-pix-qrcode@1` reads that payload and Asaas's PNG of it, so the core's QR node is not
  needed. `br/pix-payload@1` builds a *static* Pix by key, with no PSP: nobody tells the app it was paid, so it fits a
  donation or a counter (the amount and txid printed in it), not a checkout that must mark an order paid. To show an
  SVG instead of Asaas's PNG, add a `qr/generate@1` step on `${qr.payload}`.
- **The webhook check is `asaas/verify-webhook@1`, not the trigger's `signature`.** Asaas signs nothing: it sends a
  fixed token in `asaas-access-token`, which the trigger's `hmac`/`standard` schemes cannot check. The node compares
  the header with the connection's `webhookToken` in constant time, and needs no raw body.
- **`asaas/get-pix-qrcode@1` is new in the asaas connector (0.3.0).** The connector had no way to read a charge's Pix
  (only its `invoiceUrl`, Asaas's page for the payer); a recipe holds no node code, so the node went into the
  connector, with its fake and tests.
- **One Asaas customer per buyer and document**, kept in `pix_customers`: the first checkout makes it, the next ones
  reuse it.

Things to change:

- **The due date** is today: Asaas keeps a Pix charge payable after it until you delete it. A checkout that should
  expire sooner deletes the charge (or reads `expiresAt`) from a cron.
- **What "paid" does.** Add steps after `moved` with `"if": "${moved.rowsAffected} == 1 && ${request.body.event} == PAYMENT_RECEIVED"`,
  or queue them with `queue/enqueue@1` (the `invoice-on-paid` recipe issues the NFS-e and e-mails it).
- **Values** are centavos in the app and reais at Asaas (`amount_cents / 100` in SQL, never a float sum in the app).

Tested by `tests/pix-checkout.test.ts` against the asaas fake: the charge, its copia e cola and QR, and the webhook
marking it paid; a repeated or double webhook changing nothing (and a refund); a missing or wrong token refused; the
same Idempotency-Key answering the first result and another key for the same order refused, each with one charge; a
returning buyer keeping one customer; no key, a bad CPF or a value under R$ 5,00 charging nothing; another user
unable to read the order; a refused key freeing the order id; and an Asaas outage retried into one charge.
