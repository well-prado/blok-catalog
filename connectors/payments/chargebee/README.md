# chargebee

Create Chargebee customers and subscriptions, open a checkout, and read subscriptions and invoices.

| Node | What it does | Effects |
|---|---|---|
| `chargebee/create-customer@1` | Creates a customer. A retry answers the same one. `{id?, email?, firstName?, lastName?, company?, phone?, autoCollection?}` → `{id}` | `chargebee.write` |
| `chargebee/create-subscription@1` | Subscribes a customer to item prices; it may charge them right away. A retry answers the same subscription. `{customerId, items, id?, trialEnd?, coupons?, autoCollection?}` → `{subscription, invoiceId}` | `payment` |
| `chargebee/create-checkout@1` | Opens a hosted page where a new customer subscribes and pays. `{items, customerId?, email?, redirectUrl?, cancelUrl?, passThrough?}` → `{id, url, expiresAt}` | `chargebee.write` |
| `chargebee/cancel-subscription@1` | Cancels a subscription, at the end of its term unless told to do it now. `{id, now?, reasonCode?}` → `{subscription}` | `chargebee.write` |
| `chargebee/list-subscriptions@1` | Lists subscriptions, by customer or status, a page at a time. `{customerId?, status?, limit?, cursor?}` → `{subscriptions, cursor}` | none |
| `chargebee/list-invoices@1` | Lists invoices, by customer, subscription or status, the newest first. `{customerId?, subscriptionId?, status?, limit?, cursor?}` → `{invoices, cursor}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Chargebee's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`chargebee`, provider `chargebee`:

- `site`: The site's name: acme, or acme-test for the test site.
- `apiKey`: A full-access API key (secret).
- `apiBase`: Optional. Default https://<site>.chargebee.com/api/v2; the tests point it at the fake.

```bash
blokctl connection add chargebee --name chargebee --field site=<site> --field apiKey=<apiKey>
```

Every write carries the step's key in `chargebee-idempotency-key`, so a retry answers the first try's result. Chargebee keeps a key for 30 minutes: give
customers and subscriptions an `id` of your own when a run may wait longer than that, and the repeat is refused.

## Steps

```json
{ "name": "createCustomer", "node": "chargebee/create-customer@1", "inputs": { "id": "c1", "email": "ada@example.com", "firstName": "Ada" }, "connect": { "chargebee": "chargebee" } }
```

```json
{ "name": "createSubscription", "node": "chargebee/create-subscription@1", "inputs": { "customerId": "c1", "items": [ { "priceId": "pro-monthly", "quantity": 1 } ], "coupons": [ "WELCOME" ] }, "connect": { "chargebee": "chargebee" } }
```

```json
{ "name": "createCheckout", "node": "chargebee/create-checkout@1", "inputs": { "items": [ { "priceId": "pro-monthly" } ], "email": "ada@example.com" }, "connect": { "chargebee": "chargebee" } }
```

```json
{ "name": "cancelSubscription", "node": "chargebee/cancel-subscription@1", "inputs": { "id": "sub_1" }, "connect": { "chargebee": "chargebee" } }
```

```json
{ "name": "listSubscriptions", "node": "chargebee/list-subscriptions@1", "inputs": { "customerId": "c1" }, "connect": { "chargebee": "chargebee" } }
```

```json
{ "name": "listInvoices", "node": "chargebee/list-invoices@1", "inputs": { "status": "not_paid" }, "connect": { "chargebee": "chargebee" } }
```

## Use it

`examples/chargebee-create-customer.json` is ejected as `workflows/v1/chargebee-create-customer/chargebee-create-customer.json`: `POST /chargebee/create-customer` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://apidocs.chargebee.com/docs/api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
