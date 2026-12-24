# webflow

Create, change, publish and list the items of a Webflow CMS collection through the Data API v2.

| Node | What it does | Effects |
|---|---|---|
| `webflow/create-item@1` | Creates an item, staged for the site's next publish or live at once. `{collectionId, fields, live?, draft?, localeId?}` → `{status, id?}` | `webflow.write` |
| `webflow/update-item@1` | Changes some of an item's fields. Repeating it writes the same values again. `{collectionId, itemId, fields?, live?, draft?, archived?}` → `{id, fields, draft, archived, publishedAt, updatedAt}` | `webflow.write` |
| `webflow/list-items@1` | Lists a collection's items. `{collectionId, slug?, name?, limit?, offset?}` → `{items, total}` | none |
| `webflow/publish-items@1` | Puts staged items on the live site. `{collectionId, itemIds}` → `{published, problems}` | `webflow.publish` |
| `webflow/verify-webhook@1` | Checks the x-webflow-signature of a webhook and answers its event: a sent form, a published site, an order. `{signature, timestamp, body}` → `{type, payload}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Webflow's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`webflow`, provider `webflow`:

- `token`: A site token or an OAuth access token with cms:read and cms:write (secret).
- `apiBase`: Optional. Default https://api.webflow.com/v2; the tests point it at the fake.

```bash
blokctl connection add webflow --name webflow --field token=<token>
```

## Writing twice

Webflow takes no idempotency key. So `create-item` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createItem", "node": "webflow/create-item@1", "inputs": { "collectionId": "c1", "fields": { "name": "Hello", "slug": "hello" } }, "connect": { "webflow": "webflow" } }
```

```json
{ "name": "updateItem", "node": "webflow/update-item@1", "inputs": { "collectionId": "c1", "itemId": "i1", "fields": { "name": "Hello" } }, "connect": { "webflow": "webflow" } }
```

```json
{ "name": "listItems", "node": "webflow/list-items@1", "inputs": { "collectionId": "c1", "slug": "hello" }, "connect": { "webflow": "webflow" } }
```

```json
{ "name": "publishItems", "node": "webflow/publish-items@1", "inputs": { "collectionId": "c1", "itemIds": [ "i1" ] }, "connect": { "webflow": "webflow" } }
```

## Use it

`examples/webflow-create-item.json` is ejected as `workflows/v1/webflow-create-item/webflow-create-item.json`: `POST /webflow/create-item` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.webflow.com/data/reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## More steps

Connection fields added in this version:

- `webhookSecret`: Optional. The webhook's secretKey, or the client secret of the app that made it (secret), for verify-webhook.

```json
{ "name": "verifyWebhook", "node": "webflow/verify-webhook@1", "inputs": { "signature": "${request.headers.x-webflow-signature}", "timestamp": "${request.headers.x-webflow-timestamp}", "body": "${request.rawBody}" }, "connect": { "webflow": "webflow" } }
```

## Changelog

- 0.2.0: `webflow/verify-webhook@1`.
- 0.1.0: first release.
