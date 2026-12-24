# brave-search

Search the web and the news on Brave's own index, and get passages ready for an AI model.

| Node | What it does | Effects |
|---|---|---|
| `brave-search/search-web@1` | Searches the web. `{query, limit?, page?, country?, language?, since?}` → `{results, more}` | none |
| `brave-search/search-news@1` | Searches the news, newest and most relevant first. `{query, limit?, country?, language?, since?}` → `{results}` | none |
| `brave-search/get-context@1` | Gives a model the passages of the web about a question, within a number of tokens. `{query, maxTokens?, maxPages?, country?, language?}` → `{pages}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Brave Search's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`brave-search`, provider `brave-search`:

- `apiKey`: A subscription token (secret).
- `apiBase`: Optional. Default https://api.search.brave.com/res/v1; the tests point it at the fake.

```bash
blokctl connection add brave-search --name brave-search --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "searchWeb", "node": "brave-search/search-web@1", "inputs": { "query": "blok", "limit": 5, "since": "week", "country": "BR" }, "connect": { "brave-search": "brave-search" } }
```

```json
{ "name": "searchNews", "node": "brave-search/search-news@1", "inputs": { "query": "blok", "limit": 5 }, "connect": { "brave-search": "brave-search" } }
```

```json
{ "name": "getContext", "node": "brave-search/get-context@1", "inputs": { "query": "blok", "maxTokens": 2048 }, "connect": { "brave-search": "brave-search" } }
```

## Use it

`examples/brave-search-search-web.json` is ejected as `workflows/v1/brave-search-search-web/brave-search-search-web.json`: `POST /brave-search/search-web` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://api-dashboard.search.brave.com/documentation) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
