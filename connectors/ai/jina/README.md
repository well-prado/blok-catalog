# jina

Read any web page or PDF as clean Markdown for a language model, pages built in JavaScript included, and search the web, through Jina Reader.

| Node | What it does | Effects |
|---|---|---|
| `jina/read-page@1` | Reads a public web page or PDF as Markdown. `{url, selector?, waitFor?, maxTokens?, fresh?}` → `{url, title, description, content, tokens}` | none |
| `jina/search@1` | Searches the web and answers the top pages with their text as Markdown. `{query, sites?}` → `{results}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Jina Reader's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`jina`, provider `jina`:

- `apiKey`: Optional for read-page (without it, few requests a minute); needed by search (secret).
- `apiBase`: Optional. Default https://r.jina.ai, and https://s.jina.ai for search; the tests point it at the fake.

```bash
blokctl connection add jina --name jina 
```

Jina fetches the page from its own servers: use `web/fetch-readable@1` for a page that must not go through a third party.

## Steps

```json
{ "name": "readPage", "node": "jina/read-page@1", "inputs": { "url": "https://example.com/#/a", "selector": "main", "fresh": true }, "connect": { "jina": "jina" } }
```

```json
{ "name": "search", "node": "jina/search@1", "inputs": { "query": "blok 3", "sites": [ "example.com" ] }, "connect": { "jina": "jina" } }
```

## Use it

`examples/jina-read-page.json` is ejected as `workflows/v1/jina-read-page/jina-read-page.json`: `POST /jina/read-page` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://github.com/jina-ai/reader) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
