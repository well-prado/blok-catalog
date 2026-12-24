# wikipedia

Search Wikipedia and read its articles as plain text, in any language; no account.

| Node | What it does | Effects |
|---|---|---|
| `wikipedia/search-articles@1` | Finds articles by words. `{query, language?, limit?}` → `{articles, total}` | none |
| `wikipedia/get-article@1` | Reads an article as plain text: its introduction, or all of it. `{title, language?, full?}` → `{title, text, url}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Wikipedia's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`wikipedia`, provider `wikipedia`:

- `contact`: Your site or an address: Wikimedia asks for one in the User-Agent of every request and slows down those without it.
- `accessToken`: Optional. A Wikimedia personal API token (secret), for more requests an hour.
- `apiBase`: Optional. Default the Wikipedia of the asked language; another MediaWiki's address works too.

```bash
blokctl connection add wikipedia --name wikipedia --field contact=<contact>
```

Text is under CC BY-SA 4.0: link the article where you show it.

## Steps

```json
{ "name": "searchArticles", "node": "wikipedia/search-articles@1", "inputs": { "query": "Ada Lovelace", "limit": 1 }, "connect": { "wikipedia": "wikipedia" } }
```

```json
{ "name": "getArticle", "node": "wikipedia/get-article@1", "inputs": { "title": "Ada" }, "connect": { "wikipedia": "wikipedia" } }
```

## Use it

`examples/wikipedia-search-articles.json` is ejected as `workflows/v1/wikipedia-search-articles/wikipedia-search-articles.json`: `POST /wikipedia/search-articles` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://www.mediawiki.org/wiki/API:Main_page) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
