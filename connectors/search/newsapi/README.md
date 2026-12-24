# newsapi

Search the articles of 150,000 news sites and blogs, and read each country's headlines.

| Node | What it does | Effects |
|---|---|---|
| `newsapi/search-articles@1` | Searches articles by words, site, language and date. `{query?, searchIn?, domains?, excludeDomains?, sources?, language?, from?, to?, sortBy?, limit?, page?}` → `{total, articles}` | none |
| `newsapi/list-headlines@1` | Reads the top headlines of a country, a subject or a source. `{country?, category?, sources?, query?, limit?, page?}` → `{total, articles}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in NewsAPI's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`newsapi`, provider `newsapi`:

- `apiKey`: An API key (secret). The free plan is for development only, with news 24 hours late.
- `apiBase`: Optional. Default https://newsapi.org/v2; the tests point it at the fake.

```bash
blokctl connection add newsapi --name newsapi --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "searchArticles", "node": "newsapi/search-articles@1", "inputs": { "query": "blok", "language": "pt", "domains": [ "bbc.co.uk", "g1.globo.com" ] }, "connect": { "newsapi": "newsapi" } }
```

```json
{ "name": "listHeadlines", "node": "newsapi/list-headlines@1", "inputs": { "country": "us", "category": "technology" }, "connect": { "newsapi": "newsapi" } }
```

## Use it

`examples/newsapi-search-articles.json` is ejected as `workflows/v1/newsapi-search-articles/newsapi-search-articles.json`: `POST /newsapi/search-articles` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://newsapi.org/docs) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
