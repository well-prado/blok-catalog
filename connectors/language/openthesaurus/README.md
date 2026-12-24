# openthesaurus

Find German synonyms and words spelled alike with OpenThesaurus; no account.

| Node | What it does | Effects |
|---|---|---|
| `openthesaurus/find-synonyms@1` | Finds the groups of synonyms a German word is in. `{word, similar?}` → `{groups, similar}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in OpenThesaurus's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`openthesaurus`, provider `openthesaurus`:

- `contact`: Your site or an address: OpenThesaurus asks for one in the User-Agent of every request.
- `apiBase`: Optional. Default https://www.openthesaurus.de; the tests point it at the fake.

```bash
blokctl connection add openthesaurus --name openthesaurus --field contact=<contact>
```

Free, at most 60 requests a minute for each IP address. OpenThesaurus asks for a link to www.openthesaurus.de where you show its data.

## Steps

```json
{ "name": "findSynonyms", "node": "openthesaurus/find-synonyms@1", "inputs": { "word": "Test", "similar": true }, "connect": { "openthesaurus": "openthesaurus" } }
```

## Use it

`examples/openthesaurus-find-synonyms.json` is ejected as `workflows/v1/openthesaurus-find-synonyms/openthesaurus-find-synonyms.json`: `POST /openthesaurus/find-synonyms` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://www.openthesaurus.de/about/api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
