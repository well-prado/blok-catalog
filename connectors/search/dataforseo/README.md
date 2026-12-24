# dataforseo

SEO data: Google's results as they rank, and how much each keyword is searched.

| Node | What it does | Effects |
|---|---|---|
| `dataforseo/search-google@1` | Reads Google's results for a keyword in a place, with each site's position. `{keyword, locationCode, languageCode, depth?, device?}` → `{results, otherItems, costUsd}` | none |
| `dataforseo/get-search-volume@1` | Tells how often keywords are searched a month, their competition and cost per click. `{keywords, locationCode?, languageCode?}` → `{keywords, costUsd}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in DataForSEO's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`dataforseo`, provider `dataforseo`:

- `login`: The API login, an address.
- `password`: The API password (secret); not the site's.
- `apiBase`: Optional. Default https://api.dataforseo.com/v3; the tests point it at the fake.

```bash
blokctl connection add dataforseo --name dataforseo --field login=<login> --field password=<password>
```

`locationCode` is DataForSEO's number for a place: 2076 is Brazil, 2840 the United States. `GET /v3/serp/google/locations` lists them.

## Steps

```json
{ "name": "searchGoogle", "node": "dataforseo/search-google@1", "inputs": { "keyword": "c++ 50%", "locationCode": 2076, "languageCode": "pt" }, "connect": { "dataforseo": "dataforseo" } }
```

```json
{ "name": "getSearchVolume", "node": "dataforseo/get-search-volume@1", "inputs": { "keywords": [ "blok" ], "locationCode": 2076 }, "connect": { "dataforseo": "dataforseo" } }
```

## Use it

`examples/dataforseo-search-google.json` is ejected as `workflows/v1/dataforseo-search-google/dataforseo-search-google.json`: `POST /dataforseo/search-google` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.dataforseo.com/v3/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
