# magento

Read orders and products of a Magento 2 or Adobe Commerce store, change prices and stock, and ship orders.

| Node | What it does | Effects |
|---|---|---|
| `magento/list-orders@1` | Lists orders, the newest first, by status or date, a page at a time. `{status?, since?, email?, number?, limit?, page?}` → `{orders, total}` | none |
| `magento/get-product@1` | Reads a product by its SKU. `{sku}` → `{id, sku, name, price, enabled, type, attributes}` | none |
| `magento/update-product@1` | Changes a product's price, name or whether it is on sale. `{sku, price?, name?, enabled?, attributes?}` → `{sku, price}` | `magento.write` |
| `magento/set-stock@1` | Says how many of a product a source has. `{sku, quantity, source?, inStock?}` → `{updated}` | `magento.write` |
| `magento/ship-order@1` | Ships an order, whole or some items, with its tracking code. `{orderId, tracking?, items?, notify?}` → `{status, shipmentId?}` | `magento.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Adobe Commerce (Magento)'s words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`magento`, provider `magento`:

- `url`: The store's address: https://store.example.com.
- `token`: An integration's access token (secret): System, Integrations.
- `storeCode`: Optional. The store view, default the default one; all writes for every view.

```bash
blokctl connection add magento --name magento --field url=<url> --field token=<token>
```

Magento 2.4.4 and later take an integration's token as a bearer only when Stores, Configuration, Services, OAuth allows it.

## Writing twice

Adobe Commerce (Magento) takes no idempotency key. So `ship-order` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_shipped"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "listOrders", "node": "magento/list-orders@1", "inputs": { "status": "processing" }, "connect": { "magento": "magento" } }
```

```json
{ "name": "getProduct", "node": "magento/get-product@1", "inputs": { "sku": "MUG/1" }, "connect": { "magento": "magento" } }
```

```json
{ "name": "updateProduct", "node": "magento/update-product@1", "inputs": { "sku": "MUG", "price": 18 }, "connect": { "magento": "magento" } }
```

```json
{ "name": "setStock", "node": "magento/set-stock@1", "inputs": { "sku": "MUG", "quantity": 5 }, "connect": { "magento": "magento" } }
```

```json
{ "name": "shipOrder", "node": "magento/ship-order@1", "inputs": { "orderId": "12", "tracking": { "carrier": "custom", "title": "Correios", "number": "BR1" }, "notify": true }, "connect": { "magento": "magento" } }
```

## Use it

`examples/magento-list-orders.json` is ejected as `workflows/v1/magento-list-orders/magento-list-orders.json`: `POST /magento/list-orders` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.adobe.com/commerce/webapi/rest/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
