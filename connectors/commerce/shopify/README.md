# shopify

Read Shopify orders and products, change anything through the Admin GraphQL API, and check webhooks.

| Node | What it does | Effects |
|---|---|---|
| `shopify/list-orders@1` | Lists orders, newest first, with a Shopify search query, a page at a time. `{query?, limit?, cursor?}` → `{orders, cursor}` | none |
| `shopify/list-products@1` | Lists products with their variants, with a Shopify search query, a page at a time. `{query?, limit?, cursor?}` → `{products, cursor}` | none |
| `shopify/graphql-query@1` | Runs any read-only Admin GraphQL query, for what the other nodes do not cover. `{query, variables?}` → `{data}` | none |
| `shopify/graphql-mutation@1` | Runs any Admin GraphQL mutation (create a draft order, set inventory, tag a customer). The mutation's userErrors come back as provider_rejected. `{mutation, variables?}` → `{status, data?}` | `shopify.write` |
| `shopify/verify-webhook@1` | Checks a Shopify webhook's X-Shopify-Hmac-Sha256 over the raw body and answers the parsed event. `{signature, body}` → `{event}` | none |
| `shopify/ensure-webhook@1` | Leaves one webhook of one topic of a store at an address, however many times it runs. `{url, topic, filter?, webhookId?}` → `{status, webhookId}` | `shopify.webhook` |
| `shopify/delete-webhook@1` | Deletes a webhook by its id, or every one at a url. `{webhookId?, url?, topic}` → `{deleted}` | `shopify.webhook` |

Errors are the catalog's common codes (STANDARD.md), the message in Shopify's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. The Admin API answers most refusals with HTTP 200 and an `errors` list, mapped by its code (`THROTTLED` is `rate_limited`).

## The webhook registers itself

`ensure-webhook` leaves one webhook at the address, whether it runs once or a hundred times. Shopify signs with the app's client secret, so there is none to set. Subscriptions of a shopify.app.toml are left alone.

```json
{"name": "webhook", "node": "shopify/ensure-webhook@1", "inputs": {"url": "${env.BLOK_PUBLIC_URL}/hooks/shopify", "topic": "ORDERS_CREATE", "webhookId": "${kept.rows.0.webhook_id}"}, "connect": {"shopify": "shopify"}}
```

Keep the `webhookId` in a table, one row for each environment, and give the id back on the next run: a new domain then moves the same
webhook, and a preview makes one of its own instead of taking production's. Any other webhook at the same url is deleted: the address
is this step's alone. The recipe `service-webhooks` has the table, the hourly check and the run at publish.

## Connection

`shopify`, provider `shopify`:

- `shop`: The store's domain, <store>.myshopify.com.
- `accessToken`: An Admin API access token (secret).
- `apiVersion`: Optional. The API version to pin, default 2026-10.
- `webhookSecret`: The app's client secret, for verify-webhook (secret).
- `apiBase`: Optional. Default https://<shop>; the tests point it at the fake.

```bash
blokctl connection add shopify --name shopify --field shop=<shop> --field accessToken=<accessToken>
```

## Writing twice

Shopify takes no idempotency key. So `graphql-mutation` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_done"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "listOrders", "node": "shopify/list-orders@1", "inputs": { "query": "financial_status:paid" }, "connect": { "shopify": "shopify" } }
```

```json
{ "name": "listProducts", "node": "shopify/list-products@1", "inputs": { "limit": 5 }, "connect": { "shopify": "shopify" } }
```

```json
{ "name": "graphqlQuery", "node": "shopify/graphql-query@1", "inputs": { "query": "{ shop { name } }" }, "connect": { "shopify": "shopify" } }
```

```json
{ "name": "graphqlMutation", "node": "shopify/graphql-mutation@1", "inputs": { "mutation": "mutation ($id: ID!) { tagsAdd(id: $id, tags: [\"vip\"]) { node { id } userErrors { field message } } }", "variables": { "id": "gid://shopify/Order/1" } }, "connect": { "shopify": "shopify" } }
```

```json
{ "name": "verifyWebhook", "node": "shopify/verify-webhook@1", "inputs": { "signature": "${request.headers.x-shopify-hmac-sha256}", "body": "${request.rawBody}" }, "connect": { "shopify": "shopify" } }
```

## Use it

`examples/shopify-list-orders.json` is ejected as `workflows/v1/shopify-list-orders/shopify-list-orders.json`: `POST /shopify/list-orders` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://shopify.dev/docs/api/admin-graphql) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add shopify --name shopify-app --field clientId=... --field clientSecret=...
blokctl connection connect shopify --connector shopify
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Give the client connection a `shop` field, `<store>.myshopify.com`. `graphql-query` and
`graphql-mutation` need the scopes of what you ask for: add them in blok.json (`write_products`).

## Changelog

- 0.1.4: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.1.0: first release.
