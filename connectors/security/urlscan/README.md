# urlscan

Scan a suspicious address with urlscan.io, read the verdict and search past scans.

| Node | What it does | Effects |
|---|---|---|
| `urlscan/scan-url@1` | Asks for a scan of an address. `{url, visibility, country?, tags?, userAgent?, referer?}` → `{status, id?, resultUrl?}` | `urlscan.scan` |
| `urlscan/get-result@1` | Reads a scan: the verdict and the page it reached, or pending while it runs. `{id}` → `{status, malicious?, score?, categories?, brands?, url?, domain?, ip?, country?, title?, screenshotUrl?}` | none |
| `urlscan/search-scans@1` | Searches past scans. `{query, limit?, after?}` → `{scans, next}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in urlscan.io's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`urlscan`, provider `urlscan`:

- `apiKey`: The API key (secret).
- `apiBase`: Optional. Default https://urlscan.io; the tests point it at the fake.

```bash
blokctl connection add urlscan --name urlscan --field apiKey=<apiKey>
```

`public` scans can be seen by anyone, so an address that carries a token or a person's data should be `private` (or `unlisted`),
which is why visibility has no default here. A scan takes 10 seconds or more: `get-result` answers `pending` until it is ready.

## Writing twice

urlscan.io takes no idempotency key. So `scan-url` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "scanUrl", "node": "urlscan/scan-url@1", "inputs": { "url": "https://example.com", "visibility": "private" }, "connect": { "urlscan": "urlscan" } }
```

```json
{ "name": "getResult", "node": "urlscan/get-result@1", "inputs": { "id": "u1" }, "connect": { "urlscan": "urlscan" } }
```

```json
{ "name": "searchScans", "node": "urlscan/search-scans@1", "inputs": { "query": "domain:example.com" }, "connect": { "urlscan": "urlscan" } }
```

## Use it

`examples/urlscan-scan-url.json` is ejected as `workflows/v1/urlscan-scan-url/urlscan-scan-url.json`: `POST /urlscan/scan-url` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.urlscan.io) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.2 (Plane CAT-104): a wrong key is `unauthorized`, not `invalid_input` (the service answers it with a 400).
- 0.1.0: first release.
