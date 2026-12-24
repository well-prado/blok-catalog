# firecrawl

Turn web pages into Markdown or structured data, search the web, and crawl whole sites.

| Node | What it does | Effects |
|---|---|---|
| `firecrawl/scrape-page@1` | Opens one page and answers its text as Markdown, and the data you ask for. `{url, mainContentOnly?, extract?, links?, waitForMs?, country?, maxAgeSeconds?}` → `{url, status, title, markdown, links?, data?}` | none |
| `firecrawl/search@1` | Searches the web and, if asked, reads each result's page. `{query, limit?, read?, country?, location?, since?}` → `{results}` | none |
| `firecrawl/map-site@1` | Lists the addresses of a site, fast, without reading the pages. `{url, search?, limit?}` → `{links}` | none |
| `firecrawl/start-crawl@1` | Starts reading a whole site; get-crawl reads the pages, or a webhook gets them. `{url, limit?, includePaths?, excludePaths?, maxDepth?, wholeDomain?, webhookUrl?}` → `{status, crawlId?}` | `firecrawl.run` |
| `firecrawl/get-crawl@1` | Reads a crawl's state and its pages, a part at a time. `{crawlId, cursor?}` → `{state, done, total, pages, cursor}` | none |
| `firecrawl/verify-webhook@1` | Checks a crawl webhook's signature over the raw body and answers its pages. `{signature, body}` → `{type, crawlId, pages, error, event}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Firecrawl's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`firecrawl`, provider `firecrawl`:

- `apiKey`: An API key (secret).
- `webhookSecret`: The secret of Settings, Advanced, for verify-webhook.
- `apiBase`: Optional. Default https://api.firecrawl.dev/v2; the tests point it at the fake.

```bash
blokctl connection add firecrawl --name firecrawl --field apiKey=<apiKey>
```

`apiBase` also takes a Firecrawl of your own: `https://firecrawl.example.com/v2`.

## Writing twice

Firecrawl takes no idempotency key. So `start-crawl` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_started"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "scrapePage", "node": "firecrawl/scrape-page@1", "inputs": { "url": "https://example.com", "maxAgeSeconds": 0 }, "connect": { "firecrawl": "firecrawl" } }
```

```json
{ "name": "search", "node": "firecrawl/search@1", "inputs": { "query": "blok", "limit": 5, "since": "week" }, "connect": { "firecrawl": "firecrawl" } }
```

```json
{ "name": "mapSite", "node": "firecrawl/map-site@1", "inputs": { "url": "https://example.com", "limit": 100 }, "connect": { "firecrawl": "firecrawl" } }
```

```json
{ "name": "startCrawl", "node": "firecrawl/start-crawl@1", "inputs": { "url": "https://example.com", "limit": 20, "includePaths": [ "^/blog/.*" ] }, "connect": { "firecrawl": "firecrawl" } }
```

```json
{ "name": "getCrawl", "node": "firecrawl/get-crawl@1", "inputs": { "crawlId": "c1", "cursor": "10" }, "connect": { "firecrawl": "firecrawl" } }
```

```json
{ "name": "verifyWebhook", "node": "firecrawl/verify-webhook@1", "inputs": { "signature": "${request.headers.x-firecrawl-signature}", "body": "${request.rawBody}" }, "connect": { "firecrawl": "firecrawl" } }
```

## Use it

`examples/firecrawl-scrape-page.json` is ejected as `workflows/v1/firecrawl-scrape-page/firecrawl-scrape-page.json`: `POST /firecrawl/scrape-page` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.firecrawl.dev/api-reference/introduction) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
