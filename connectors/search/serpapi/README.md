# serpapi

Read Google's results (web, news, images, shopping, maps) as data with SerpApi.

| Node | What it does | Effects |
|---|---|---|
| `serpapi/search-web@1` | Searches Google and answers the organic results. `{query, country?, language?, location?, page?}` → `{results, answer, questions}` | none |
| `serpapi/search@1` | Runs any SerpApi engine (google_news, google_images, google_shopping, google_maps, youtube, ...) and answers what it answers. `{engine, params}` → `{data}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in SerpApi's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. A 429 because the plan has no searches left is `quota_exceeded`.

## Connection

`serpapi`, provider `serpapi`:

- `apiKey`: The API key (secret).
- `apiBase`: Optional. Default https://serpapi.com; the tests point it at the fake.

```bash
blokctl connection add serpapi --name serpapi --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "searchWeb", "node": "serpapi/search-web@1", "inputs": { "query": "coffee", "country": "br" }, "connect": { "serpapi": "serpapi" } }
```

```json
{ "name": "search", "node": "serpapi/search@1", "inputs": { "engine": "google_news", "params": { "q": "blok" } }, "connect": { "serpapi": "serpapi" } }
```

## Use it

`examples/serpapi-search-web.json` is ejected as `workflows/v1/serpapi-search-web/serpapi-search-web.json`: `POST /serpapi/search-web` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://serpapi.com/search-api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
