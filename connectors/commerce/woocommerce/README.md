# woocommerce

Read and update WooCommerce orders, create and change products, and check webhooks through the WooCommerce REST API v3.

| Node | What it does | Effects |
|---|---|---|
| `woocommerce/list-orders@1` | Lists orders, newest first, a page at a time. `{status?, after?, search?, page?, limit?}` → `{orders, total, pages}` | none |
| `woocommerce/update-order@1` | Moves an order to another status, or writes its meta data. Repeating it writes the same values again. `{orderId, status?, meta?}` → `{id, orderStatus}` | `woocommerce.write` |
| `woocommerce/create-product@1` | Creates a simple product. With a sku, WooCommerce refuses a second one with the same sku. `{name, sku?, price?, description?, status?, stock?, imageUrls?, categoryIds?}` → `{status, id?, url?}` | `woocommerce.write` |
| `woocommerce/update-product@1` | Changes a product's price, stock, name or status. Repeating it writes the same values again. `{productId, name?, price?, salePrice?, stock?, status?}` → `{id, url}` | `woocommerce.write` |
| `woocommerce/verify-webhook@1` | Checks a WooCommerce webhook's X-WC-Webhook-Signature over the raw body and answers the parsed event. `{signature, body}` → `{event}` | none |
| `woocommerce/get-order@1` | Reads an order: who bought, what, and where it goes. `{orderId}` → `{id, number, orderStatus, currency, total, createdAt, customerId, email, phone, paymentMethod, note, items, billing, shipping, payUrl}` | none |
| `woocommerce/create-order@1` | Creates an order, paid already or to be paid at payUrl. `{items, customerId?, billing?, shipping?, paid?, paymentMethod?, coupons?, note?, metadata?}` → `{status, order}` | `woocommerce.write` |
| `woocommerce/add-order-note@1` | Writes a note on an order, for the shop or emailed to the customer. `{orderId, note, toCustomer?}` → `{status, noteId?}` | `woocommerce.write` |
| `woocommerce/list-products@1` | Finds products by name, SKU, category or stock, a page at a time. `{search?, sku?, categoryId?, stock?, status?, changedAfter?, page?, limit?}` → `{products, total, pages}` | none |
| `woocommerce/delete-product@1` | Puts a product in the trash, or erases it for good. `{productId, forever?}` → `{deleted}` | `woocommerce.delete` |
| `woocommerce/list-customers@1` | Finds the shop's customers by email or name, a page at a time. `{email?, search?, role?, page?, limit?}` → `{customers, total, pages}` | none |
| `woocommerce/create-customer@1` | Creates a customer's account. WooCommerce refuses an email that has one. `{email, firstName?, lastName?, username?, billing?, shipping?}` → `{customerId}` | `woocommerce.write` |
| `woocommerce/ensure-webhook@1` | Leaves one webhook of one topic of a store at an address, however many times it runs. `{url, topic, webhookId?}` → `{status, webhookId}` | `woocommerce.webhook` |
| `woocommerce/delete-webhook@1` | Deletes a webhook by its id, or every one at a url. `{webhookId?, url?, topic}` → `{deleted}` | `woocommerce.webhook` |

Errors are the catalog's common codes (STANDARD.md), the message in WooCommerce's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## The webhook registers itself

`ensure-webhook` leaves one webhook at the address, whether it runs once or a hundred times. The connection's webhookSecret signs what it sends, and goes with every update. It is turned on again when WooCommerce turned it off after failures.

```json
{"name": "webhook", "node": "woocommerce/ensure-webhook@1", "inputs": {"url": "${env.BLOK_PUBLIC_URL}/hooks/woocommerce", "topic": "order.created", "webhookId": "${kept.rows.0.webhook_id}"}, "connect": {"woocommerce": "woocommerce"}}
```

Keep the `webhookId` in a table, one row for each environment, and give the id back on the next run: a new domain then moves the same
webhook, and a preview makes one of its own instead of taking production's. Any other webhook at the same url is deleted: the address
is this step's alone. The recipe `service-webhooks` has the table, the hourly check and the run at publish.

## Connection

`woocommerce`, provider `woocommerce`:

- `siteUrl`: The store's URL, https only (the key travels as Basic auth).
- `consumerKey`: A REST API consumer key, ck_... (secret).
- `consumerSecret`: Its consumer secret, cs_... (secret).
- `webhookSecret`: The webhook's secret, for verify-webhook (secret).

```bash
blokctl connection add woocommerce --name woocommerce --field siteUrl=<siteUrl> --field consumerKey=<consumerKey> --field consumerSecret=<consumerSecret>
```

## Writing twice

WooCommerce takes no idempotency key. So `create-product` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "listOrders", "node": "woocommerce/list-orders@1", "inputs": { "status": "processing" }, "connect": { "woocommerce": "woocommerce" } }
```

```json
{ "name": "updateOrder", "node": "woocommerce/update-order@1", "inputs": { "orderId": 727, "status": "completed" }, "connect": { "woocommerce": "woocommerce" } }
```

```json
{ "name": "createProduct", "node": "woocommerce/create-product@1", "inputs": { "name": "Mug", "sku": "MUG", "price": "19.90", "stock": 5 }, "connect": { "woocommerce": "woocommerce" } }
```

```json
{ "name": "updateProduct", "node": "woocommerce/update-product@1", "inputs": { "productId": 794, "price": "24.90" }, "connect": { "woocommerce": "woocommerce" } }
```

```json
{ "name": "verifyWebhook", "node": "woocommerce/verify-webhook@1", "inputs": { "signature": "${request.headers.x-wc-webhook-signature}", "body": "${request.rawBody}" }, "connect": { "woocommerce": "woocommerce" } }
```

## Use it

`examples/woocommerce-list-orders.json` is ejected as `workflows/v1/woocommerce-list-orders/woocommerce-list-orders.json`: `POST /woocommerce/list-orders` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://woocommerce.github.io/woocommerce-rest-api-docs/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## More steps

```json
{ "name": "getOrder", "node": "woocommerce/get-order@1", "inputs": { "orderId": 9 }, "connect": { "woocommerce": "woocommerce" } }
```

```json
{ "name": "createOrder", "node": "woocommerce/create-order@1", "inputs": { "items": [ { "productId": 3, "quantity": 2 } ], "billing": { "firstName": "Ana", "address1": "Rua A, 1", "email": "ana@example.com" }, "metadata": { "source": "whatsapp" } }, "connect": { "woocommerce": "woocommerce" } }
```

```json
{ "name": "addOrderNote", "node": "woocommerce/add-order-note@1", "inputs": { "orderId": 9, "note": "Shipped", "toCustomer": true }, "connect": { "woocommerce": "woocommerce" } }
```

```json
{ "name": "listProducts", "node": "woocommerce/list-products@1", "inputs": { "search": "mug" }, "connect": { "woocommerce": "woocommerce" } }
```

```json
{ "name": "deleteProduct", "node": "woocommerce/delete-product@1", "inputs": { "productId": 3 }, "connect": { "woocommerce": "woocommerce" } }
```

```json
{ "name": "listCustomers", "node": "woocommerce/list-customers@1", "inputs": { "email": "ana@example.com" }, "connect": { "woocommerce": "woocommerce" } }
```

```json
{ "name": "createCustomer", "node": "woocommerce/create-customer@1", "inputs": { "email": "ana@example.com", "firstName": "Ana" }, "connect": { "woocommerce": "woocommerce" } }
```

## Changelog

- 0.2.0: `woocommerce/get-order@1`, `woocommerce/create-order@1`, `woocommerce/add-order-note@1`, `woocommerce/list-products@1`, `woocommerce/delete-product@1`, `woocommerce/list-customers@1` and `woocommerce/create-customer@1`.
- 0.1.3: an order or a product that isn't there is `not_found`; an item without a sku answers null (CAT-58).
- 0.1.0: first release.
