# dropcontact

Find and verify professional e-mails and fill in people's and companies' data with Dropcontact.

| Node | What it does | Effects |
|---|---|---|
| `dropcontact/enrich@1` | Asks Dropcontact to enrich up to 250 people. The answer comes later: read it with get-enrichment. It spends credits. `{contacts, siren?, language?}` → `{status, requestId?, creditsLeft?}` | `dropcontact.credits` |
| `dropcontact/get-enrichment@1` | Reads an enrichment; done is false while Dropcontact works on it. `{requestId}` → `{done, contacts, reason?}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Dropcontact's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`dropcontact`, provider `dropcontact`:

- `apiKey`: The API key (secret).
- `apiBase`: Optional. Default https://api.dropcontact.com; the tests point it at the fake.

```bash
blokctl connection add dropcontact --name dropcontact --field apiKey=<apiKey>
```

## Writing twice

Dropcontact takes no idempotency key. So `enrich` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_requested"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "enrich", "node": "dropcontact/enrich@1", "inputs": { "contacts": [ { "firstName": "Ada", "lastName": "Lovelace", "company": "Analytical", "ref": "7" } ] }, "connect": { "dropcontact": "dropcontact" } }
```

```json
{ "name": "getEnrichment", "node": "dropcontact/get-enrichment@1", "inputs": { "requestId": "r1" }, "connect": { "dropcontact": "dropcontact" } }
```

## Use it

`examples/dropcontact-enrich.json` is ejected as `workflows/v1/dropcontact-enrich/dropcontact-enrich.json`: `POST /dropcontact/enrich` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.dropcontact.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
