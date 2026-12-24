# brightdata

Open pages that block bots, get search results as data, and run Bright Data's ready scrapers (LinkedIn, Amazon, Instagram, ...).

| Node | What it does | Effects |
|---|---|---|
| `brightdata/fetch-page@1` | Opens a page through Web Unlocker, past captchas and blocks, and answers it as Markdown or HTML. `{url, format?, country?, render?}` → `{status, content}` | none |
| `brightdata/search@1` | Searches Google and answers the results as data. `{query, country?, language?, start?}` → `{results, raw}` | none |
| `brightdata/start-collection@1` | Starts a ready scraper on a list of inputs; get-collection tells when it is done. `{datasetId, inputs, discoverBy?, limitPerInput?, webhookUrl?}` → `{status, collectionId?}` | `brightdata.run` |
| `brightdata/get-collection@1` | Tells whether a collection is running, ready or failed. `{collectionId}` → `{state, error}` | none |
| `brightdata/list-records@1` | Reads the rows of a collection that is ready, in parts of 1000 or more. `{collectionId, part?, partSize?}` → `{records, more}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Bright Data's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`brightdata`, provider `brightdata`:

- `apiKey`: An API key (secret).
- `unlockerZone`: The name of a Web Unlocker zone, for fetch-page.
- `serpZone`: The name of a SERP API zone, for search.
- `apiBase`: Optional. Default https://api.brightdata.com; the tests point it at the fake.

```bash
blokctl connection add brightdata --name brightdata --field apiKey=<apiKey>
```

`datasetId` names a ready scraper (`gd_l1viktl72bvl7bjuj0` is LinkedIn profiles): each one's page in Bright Data shows it and the fields
of its `inputs`.

## Writing twice

Bright Data takes no idempotency key. So `start-collection` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_started"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "fetchPage", "node": "brightdata/fetch-page@1", "inputs": { "url": "https://example.com", "country": "br" }, "connect": { "brightdata": "brightdata" } }
```

```json
{ "name": "search", "node": "brightdata/search@1", "inputs": { "query": "blok & co", "country": "br" }, "connect": { "brightdata": "brightdata" } }
```

```json
{ "name": "startCollection", "node": "brightdata/start-collection@1", "inputs": { "datasetId": "gd_x", "inputs": [ { "url": "https://www.linkedin.com/in/ada" } ], "limitPerInput": 10, "webhookUrl": "https://app.example.com/rows" }, "connect": { "brightdata": "brightdata" } }
```

```json
{ "name": "getCollection", "node": "brightdata/get-collection@1", "inputs": { "collectionId": "s_1" }, "connect": { "brightdata": "brightdata" } }
```

```json
{ "name": "listRecords", "node": "brightdata/list-records@1", "inputs": { "collectionId": "s_1" }, "connect": { "brightdata": "brightdata" } }
```

## Use it

`examples/brightdata-fetch-page.json` is ejected as `workflows/v1/brightdata-fetch-page/brightdata-fetch-page.json`: `POST /brightdata/fetch-page` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.brightdata.com/api-reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
