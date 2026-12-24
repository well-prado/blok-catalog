# cloudflare

Cloudflare over its API: DNS records, clearing the cache, Workers AI models, KV, D1 databases, and reading web pages as Markdown.

| Node | What it does | Effects |
|---|---|---|
| `cloudflare/list-zones@1` | Lists the sites of the account. `{name?, page?, limit?}` → `{zones, total}` | none |
| `cloudflare/list-records@1` | Lists a site's DNS records. `{zoneId, name?, type?, page?, limit?}` → `{records, total}` | none |
| `cloudflare/create-record@1` | Creates a DNS record. The same one twice is a conflict, so a retry makes no second. `{zoneId, type, name, content, ttl?, proxied?, priority?, comment?}` → `{record}` | `cloudflare.dns` |
| `cloudflare/update-record@1` | Changes the fields given of a DNS record. `{zoneId, recordId, type?, name?, content?, ttl?, proxied?, priority?, comment?}` → `{record}` | `cloudflare.dns` |
| `cloudflare/delete-record@1` | Deletes a DNS record. `{zoneId, recordId}` → `{deleted}` | `cloudflare.dns` |
| `cloudflare/purge-cache@1` | Clears a site's cache: some addresses, or all of it. `{zoneId, urls?, everything?}` → `{purged}` | `cloudflare.cache` |
| `cloudflare/run-ai@1` | Runs a Workers AI model: text, embeddings, images, speech. `{model, input}` → `{result, contentBase64}` | `cloudflare.ai` |
| `cloudflare/get-value@1` | Reads a key of a Workers KV namespace. `{namespaceId, key}` → `{value}` | none |
| `cloudflare/set-value@1` | Writes a key of a Workers KV namespace. The edge sees it within a minute. `{namespaceId, key, value, expiresInSeconds?}` → `{written}` | `cloudflare.kv` |
| `cloudflare/query-d1@1` | Runs one SQL statement on a D1 database. A write whose answer was lost may have happened: make it safe to repeat. `{databaseId, sql, params?}` → `{rows, changes, lastRowId}` | `cloudflare.d1` |
| `cloudflare/read-page@1` | Opens a page in a real browser and answers its Markdown. `{url}` → `{markdown, title, finalUrl, pageStatus}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Cloudflare's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`cloudflare`, provider `cloudflare`:

- `apiToken`: An API token (secret), from My Profile > API Tokens, with only the permissions the nodes you use need.
- `accountId`: The account's id: Workers AI, KV, D1 and read-page need it.
- `apiBase`: Optional. Default https://api.cloudflare.com/client/v4; the tests point it at the fake.

```bash
blokctl connection add cloudflare --name cloudflare --field apiToken=<apiToken>
```

Permissions by node: Zone > DNS > Edit for the records, Zone > Cache Purge, Account > Workers AI, Workers KV Storage, D1, and Browser Rendering for
read-page. R2, Cloudflare's storage, speaks S3: use the s3 connector.

## Steps

```json
{ "name": "listZones", "node": "cloudflare/list-zones@1", "inputs": { "name": "example.com" }, "connect": { "cloudflare": "cloudflare" } }
```

```json
{ "name": "listRecords", "node": "cloudflare/list-records@1", "inputs": { "zoneId": "z1", "name": "app.example.com" }, "connect": { "cloudflare": "cloudflare" } }
```

```json
{ "name": "createRecord", "node": "cloudflare/create-record@1", "inputs": { "zoneId": "z1", "type": "A", "name": "app.example.com", "content": "192.0.2.1", "proxied": true }, "connect": { "cloudflare": "cloudflare" } }
```

```json
{ "name": "updateRecord", "node": "cloudflare/update-record@1", "inputs": { "zoneId": "z1", "recordId": "r1", "content": "192.0.2.1" }, "connect": { "cloudflare": "cloudflare" } }
```

```json
{ "name": "deleteRecord", "node": "cloudflare/delete-record@1", "inputs": { "zoneId": "z1", "recordId": "r1" }, "connect": { "cloudflare": "cloudflare" } }
```

```json
{ "name": "purgeCache", "node": "cloudflare/purge-cache@1", "inputs": { "zoneId": "z1", "urls": [ "https://example.com/a.css" ] }, "connect": { "cloudflare": "cloudflare" } }
```

```json
{ "name": "runAi", "node": "cloudflare/run-ai@1", "inputs": { "model": "@cf/meta/llama-3.1-8b-instruct", "input": { "prompt": "Oi" } }, "connect": { "cloudflare": "cloudflare" } }
```

```json
{ "name": "getValue", "node": "cloudflare/get-value@1", "inputs": { "namespaceId": "ns1", "key": "a/b" }, "connect": { "cloudflare": "cloudflare" } }
```

```json
{ "name": "setValue", "node": "cloudflare/set-value@1", "inputs": { "namespaceId": "ns1", "key": "k", "value": "oi", "expiresInSeconds": 60 }, "connect": { "cloudflare": "cloudflare" } }
```

```json
{ "name": "queryD1", "node": "cloudflare/query-d1@1", "inputs": { "databaseId": "d1", "sql": "SELECT * FROM t WHERE id = ?", "params": [ "1" ] }, "connect": { "cloudflare": "cloudflare" } }
```

```json
{ "name": "readPage", "node": "cloudflare/read-page@1", "inputs": { "url": "https://example.com" }, "connect": { "cloudflare": "cloudflare" } }
```

## Use it

`examples/cloudflare-list-zones.json` is ejected as `workflows/v1/cloudflare-list-zones/cloudflare-list-zones.json`: `POST /cloudflare/list-zones` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.cloudflare.com/api/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
