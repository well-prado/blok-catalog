# crunchbase

Companies, people and funding rounds from Crunchbase: search with filters, read one with its relations, and find an id by name.

| Node | What it does | Effects |
|---|---|---|
| `crunchbase/search@1` | Finds companies, people or rounds that match every filter. `{kind, fields, filters?, orderBy?, descending?, limit?, after?}` → `{items, total, next}` | none |
| `crunchbase/get@1` | Reads one company, person or round, with the relations asked for. `{kind, id, fields, cards?}` → `{uuid, fields, cards}` | none |
| `crunchbase/find-id@1` | Finds companies, people, places or categories by the start of their name. `{text, kinds?, limit?}` → `{matches}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Crunchbase's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`crunchbase`, provider `crunchbase`:

- `apiKey`: The API key (secret) Crunchbase gives to a licensed account.
- `apiBase`: Optional. Default https://api.crunchbase.com/v4/data; the tests point it at the fake.

```bash
blokctl connection add crunchbase --name crunchbase --field apiKey=<apiKey>
```

Which kinds and fields answer depends on the license; a field you ask for and may not see is left out. At most 200 calls a minute and 3 at a time
for each key: give the queue that calls it `"concurrency": 3`. Crunchbase asks for a visible link next to its data.

## Steps

```json
{ "name": "search", "node": "crunchbase/search@1", "inputs": { "kind": "organizations", "fields": [ "identifier" ], "filters": [ { "field": "categories", "operator": "includes", "values": [ "c1" ] } ], "orderBy": "rank_org", "limit": 1 }, "connect": { "crunchbase": "crunchbase" } }
```

```json
{ "name": "get", "node": "crunchbase/get@1", "inputs": { "kind": "organizations", "id": "loja", "fields": [ "identifier", "founded_on" ], "cards": [ "founders" ] }, "connect": { "crunchbase": "crunchbase" } }
```

```json
{ "name": "findId", "node": "crunchbase/find-id@1", "inputs": { "text": "loj", "kinds": [ "organizations", "people" ], "limit": 1 }, "connect": { "crunchbase": "crunchbase" } }
```

## Use it

`examples/crunchbase-search.json` is ejected as `workflows/v1/crunchbase-search/crunchbase-search.json`: `POST /crunchbase/search` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://data.crunchbase.com/docs/api-essentials) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
