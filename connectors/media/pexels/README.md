# pexels

Free stock photos and videos, found by what they show.

| Node | What it does | Effects |
|---|---|---|
| `pexels/search-photos@1` | Finds photos by what they show. `{query, orientation?, size?, color?, locale?, limit?, page?}` → `{photos, total, more}` | none |
| `pexels/list-curated@1` | Lists the photos Pexels' team picked, new ones every hour. `{limit?, page?}` → `{photos, more}` | none |
| `pexels/search-videos@1` | Finds videos by what they show, each with its files by size. `{query, orientation?, size?, locale?, limit?, page?}` → `{videos, total, more}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Pexels's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`pexels`, provider `pexels`:

- `apiKey`: An API key (secret), from pexels.com/api.
- `apiBase`: Optional. Default https://api.pexels.com; the tests point it at the fake.

```bash
blokctl connection add pexels --name pexels --field apiKey=<apiKey>
```

Pexels asks you to credit the photographer and link to Pexels where you can. The free plan has a limit by hour and by month.

## Steps

```json
{ "name": "searchPhotos", "node": "pexels/search-photos@1", "inputs": { "query": "cat", "orientation": "portrait", "limit": 5 }, "connect": { "pexels": "pexels" } }
```

```json
{ "name": "listCurated", "node": "pexels/list-curated@1", "inputs": { "limit": 1 }, "connect": { "pexels": "pexels" } }
```

```json
{ "name": "searchVideos", "node": "pexels/search-videos@1", "inputs": { "query": "cat", "orientation": "portrait", "limit": 1 }, "connect": { "pexels": "pexels" } }
```

## Use it

`examples/pexels-search-photos.json` is ejected as `workflows/v1/pexels-search-photos/pexels-search-photos.json`: `POST /pexels/search-photos` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://www.pexels.com/api/documentation/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
