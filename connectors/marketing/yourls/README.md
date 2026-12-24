# yourls

Shorten links on your own YOURLS server and read their clicks.

| Node | What it does | Effects |
|---|---|---|
| `yourls/shorten@1` | Makes a short link; an address the server already has answers the same link. `{url, keyword?, title?}` → `{shortUrl, keyword, existed}` | `yourls.write` |
| `yourls/expand@1` | Reads where a short link goes. `{shortUrl}` → `{url, title}` | none |
| `yourls/get-clicks@1` | Reads how many times a short link was opened. `{shortUrl}` → `{url, title, clicks}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in YOURLS's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`yourls`, provider `yourls`:

- `url`: The server's address, without /yourls-api.php.
- `signature`: The secret signature token (secret): Tools page.

```bash
blokctl connection add yourls --name yourls --field url=<url> --field signature=<signature>
```

## Steps

```json
{ "name": "shorten", "node": "yourls/shorten@1", "inputs": { "url": "https://example.com/a", "keyword": "ozh" }, "connect": { "yourls": "yourls" } }
```

```json
{ "name": "expand", "node": "yourls/expand@1", "inputs": { "shortUrl": "ozh" }, "connect": { "yourls": "yourls" } }
```

```json
{ "name": "getClicks", "node": "yourls/get-clicks@1", "inputs": { "shortUrl": "ozh" }, "connect": { "yourls": "yourls" } }
```

## Use it

`examples/yourls-shorten.json` is ejected as `workflows/v1/yourls-shorten/yourls-shorten.json`: `POST /yourls/shorten` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://yourls.org/docs/guide/advanced/api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
