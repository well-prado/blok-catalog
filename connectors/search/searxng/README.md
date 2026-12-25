# searxng

Search the web through your own SearXNG server.

| Node | What it does | Effects |
|---|---|---|
| `searxng/search@1` | Searches and answers the results of every engine the server uses. `{query, categories?, engines?, language?, timeRange?, safeSearch?, page?}` → `{results, suggestions, answers, unresponsive}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in SearXNG's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`searxng`, provider `searxng`:

- `url`: The server's address. Its settings.yml must list json in search.formats.

```bash
blokctl connection add searxng --name searxng --field url=<url>
```

## Steps

```json
{ "name": "search", "node": "searxng/search@1", "inputs": { "query": "blok", "timeRange": "month" }, "connect": { "searxng": "searxng" } }
```

## Use it

`examples/searxng-search.json` is ejected as `workflows/v1/searxng-search/searxng-search.json`: `POST /searxng/search` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.searxng.org/dev/search_api.html) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.2.0: `unresponsive`, the engines that failed: no results may mean a blocked engine, not an empty web.
- 0.1.0: first release.
