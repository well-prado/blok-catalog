# unleashed

Read products, stock on hand and sales orders from Unleashed, the inventory software.

| Node | What it does | Effects |
|---|---|---|
| `unleashed/list-products@1` | Lists the products on sale, by code or words. `{search?, code?, barcode?, obsolete?, modifiedSince?, page?, limit?}` → `{products, total, pages}` | none |
| `unleashed/list-stock@1` | Lists the stock on hand of the products, now or on a date. `{warehouseCode?, productIds?, date?, modifiedSince?, page?, limit?}` → `{stock, total, pages}` | none |
| `unleashed/get-stock@1` | Reads a product's stock on hand, over all warehouses. `{productId}` → `{stock}` | none |
| `unleashed/list-orders@1` | Lists the sales orders, the last changed first. `{status?, customerCode?, number?, from?, to?, modifiedSince?, page?, limit?}` → `{orders, total, pages}` | none |
| `unleashed/get-order@1` | Reads a sales order with its lines. `{orderId}` → `{order}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Unleashed's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. Unleashed answers 403 to a wrong key as well as to a missing right: both are `forbidden`.

## Connection

`unleashed`, provider `unleashed`:

- `apiId`: The API id: Integration > Unleashed API Access.
- `apiKey`: Its key (secret): it signs each call and is never sent.
- `client`: Optional. The client-type Unleashed asks for, yourcompany/yourapp. Default blok/catalog.
- `apiBase`: Optional. Default https://api.unleashedsoftware.com; the tests point it at the fake.

```bash
blokctl connection add unleashed --name unleashed --field apiId=<apiId> --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "listProducts", "node": "unleashed/list-products@1", "inputs": { "search": "nails" }, "connect": { "unleashed": "unleashed" } }
```

```json
{ "name": "listStock", "node": "unleashed/list-stock@1", "inputs": { "warehouseCode": "MAIN", "productIds": [ "a", "b" ] }, "connect": { "unleashed": "unleashed" } }
```

```json
{ "name": "getStock", "node": "unleashed/get-stock@1", "inputs": { "productId": "23280680-a2bd-4873-a390-501e0f3399d1" }, "connect": { "unleashed": "unleashed" } }
```

```json
{ "name": "listOrders", "node": "unleashed/list-orders@1", "inputs": { "status": "Parked" }, "connect": { "unleashed": "unleashed" } }
```

```json
{ "name": "getOrder", "node": "unleashed/get-order@1", "inputs": { "orderId": "23280680-a2bd-4873-a390-501e0f3399d1" }, "connect": { "unleashed": "unleashed" } }
```

## Use it

`examples/unleashed-list-products.json` is ejected as `workflows/v1/unleashed-list-products/unleashed-list-products.json`: `POST /unleashed/list-products` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://apidocs.unleashedsoftware.com/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
