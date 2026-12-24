# exa

Search the web by meaning, read the pages found, and get an answer with its sources.

| Node | What it does | Effects |
|---|---|---|
| `exa/search@1` | Finds pages about a question, and reads them if asked. `{query, limit?, includeDomains?, excludeDomains?, publishedAfter?, publishedBefore?, text?, maxCharacters?, highlights?, summary?}` → `{results}` | none |
| `exa/get-contents@1` | Reads pages by address; those it could not read come apart. `{urls, text?, maxCharacters?, highlights?, summary?, maxAgeHours?}` → `{pages, failed}` | none |
| `exa/answer@1` | Answers a question from the web, with the pages it used. `{question, instructions?, schema?}` → `{answer, sources}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Exa's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`exa`, provider `exa`:

- `apiKey`: An API key (secret).
- `apiBase`: Optional. Default https://api.exa.ai; the tests point it at the fake.

```bash
blokctl connection add exa --name exa --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "search", "node": "exa/search@1", "inputs": { "query": "how BLOK runs a workflow", "limit": 3, "text": true, "maxCharacters": 500, "summary": "what it is" }, "connect": { "exa": "exa" } }
```

```json
{ "name": "getContents", "node": "exa/get-contents@1", "inputs": { "urls": [ "https://example.com", "https://nope" ], "maxAgeHours": 0 }, "connect": { "exa": "exa" } }
```

```json
{ "name": "answer", "node": "exa/answer@1", "inputs": { "question": "What is the capital of Brazil?" }, "connect": { "exa": "exa" } }
```

## Use it

`examples/exa-search.json` is ejected as `workflows/v1/exa-search/exa-search.json`: `POST /exa/search` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://exa.ai/docs/reference/search) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
