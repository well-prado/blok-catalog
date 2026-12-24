# serper

Google results as data: the web, the news and places on the map.

| Node | What it does | Effects |
|---|---|---|
| `serper/search@1` | Searches Google and answers the results, the direct answer and the questions people ask. `{query, country?, language?, location?, limit?, page?, since?}` → `{results, answer, questions, related}` | none |
| `serper/search-news@1` | Searches Google News. `{query, country?, language?, limit?, since?}` → `{results}` | none |
| `serper/search-places@1` | Finds businesses on Google Maps, with address, phone and rating. `{query, country?, language?, location?, page?}` → `{places}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Serper's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`serper`, provider `serper`:

- `apiKey`: An API key (secret).
- `apiBase`: Optional. Default https://google.serper.dev; the tests point it at the fake.

```bash
blokctl connection add serper --name serper --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "search", "node": "serper/search@1", "inputs": { "query": "blok", "country": "br", "since": "month" }, "connect": { "serper": "serper" } }
```

```json
{ "name": "searchNews", "node": "serper/search-news@1", "inputs": { "query": "blok" }, "connect": { "serper": "serper" } }
```

```json
{ "name": "searchPlaces", "node": "serper/search-places@1", "inputs": { "query": "padaria em Campinas", "country": "br" }, "connect": { "serper": "serper" } }
```

## Use it

`examples/serper-search.json` is ejected as `workflows/v1/serper-search/serper-search.json`: `POST /serper/search` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://serper.dev) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
