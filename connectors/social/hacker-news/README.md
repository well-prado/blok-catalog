# hacker-news

Search Hacker News and read its front page and discussions; no account needed.

| Node | What it does | Effects |
|---|---|---|
| `hacker-news/search-stories@1` | Searches stories, by relevance or the newest first. `{query, newest?, minPoints?, since?, limit?, page?}` → `{stories, pages}` | none |
| `hacker-news/front-page@1` | Reads the stories on the front page now. `{limit?}` → `{stories}` | none |
| `hacker-news/get-comments@1` | Reads a story's discussion, replies included, flattened in reading order. `{storyId, maxDepth?}` → `{title, comments}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Hacker News's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`hacker-news`, provider `hacker-news`, optional: without it the nodes call the public API:

- `apiBase`: Optional. Default https://hn.algolia.com/api/v1; the tests point it at the fake.

```bash
blokctl connection add hacker-news --name hacker-news 
```

## Steps

```json
{ "name": "searchStories", "node": "hacker-news/search-stories@1", "inputs": { "query": "dropbox", "minPoints": 100 }, "connect": { "hacker-news": "hacker-news" } }
```

```json
{ "name": "frontPage", "node": "hacker-news/front-page@1", "inputs": {}, "connect": { "hacker-news": "hacker-news" } }
```

```json
{ "name": "getComments", "node": "hacker-news/get-comments@1", "inputs": { "storyId": "8863" }, "connect": { "hacker-news": "hacker-news" } }
```

## Use it

`examples/hacker-news-search-stories.json` is ejected as `workflows/v1/hacker-news-search-stories/hacker-news-search-stories.json`: `POST /hacker-news/search-stories` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://hn.algolia.com/api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
