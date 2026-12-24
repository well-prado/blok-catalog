# tavily

Web search made for AI: results with their text, an answer with sources, and pages, sites and site maps as text.

| Node | What it does | Effects |
|---|---|---|
| `tavily/search@1` | Searches the web and answers each result's text, best first, with an answer if asked. `{query, limit?, depth?, topic?, since?, answer?, fullText?, includeDomains?, excludeDomains?, country?}` → `{answer, results}` | none |
| `tavily/extract-pages@1` | Reads up to 20 pages as Markdown; those it could not read come apart. `{urls, query?, depth?}` → `{pages, failed}` | none |
| `tavily/crawl-site@1` | Follows a site's links and reads the pages, in one call of up to 150 seconds. `{url, instructions?, limit?, maxDepth?, selectPaths?, excludePaths?}` → `{pages}` | none |
| `tavily/map-site@1` | Lists a site's addresses without reading the pages. `{url, instructions?, limit?, maxDepth?}` → `{urls}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Tavily's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`tavily`, provider `tavily`:

- `apiKey`: An API key (secret).
- `apiBase`: Optional. Default https://api.tavily.com; the tests point it at the fake.

```bash
blokctl connection add tavily --name tavily --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "search", "node": "tavily/search@1", "inputs": { "query": "blok framework", "limit": 5, "answer": true, "topic": "news" }, "connect": { "tavily": "tavily" } }
```

```json
{ "name": "extractPages", "node": "tavily/extract-pages@1", "inputs": { "urls": [ "https://example.com", "https://nope" ] }, "connect": { "tavily": "tavily" } }
```

```json
{ "name": "crawlSite", "node": "tavily/crawl-site@1", "inputs": { "url": "https://example.com", "limit": 10 }, "connect": { "tavily": "tavily" } }
```

```json
{ "name": "mapSite", "node": "tavily/map-site@1", "inputs": { "url": "https://example.com" }, "connect": { "tavily": "tavily" } }
```

## Use it

`examples/tavily-search.json` is ejected as `workflows/v1/tavily-search/tavily-search.json`: `POST /tavily/search` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.tavily.com/documentation/api-reference/introduction) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
