# scrapingbee

Open a page in a real browser behind changing addresses, and take data out of it with selectors or a question.

| Node | What it does | Effects |
|---|---|---|
| `scrapingbee/fetch-page@1` | Opens a page and answers its Markdown or HTML, or the data its rules or a question ask for. `{url, format?, extractRules?, question?, renderJs?, premiumProxy?, country?, waitFor?, waitMs?}` → `{status, url, content, data, credits}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in ScrapingBee's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. The page's own 404, 410 and 413 come as ScrapingBee's answer too.

## Connection

`scrapingbee`, provider `scrapingbee`:

- `apiKey`: An API key (secret).
- `apiBase`: Optional. Default https://app.scrapingbee.com/api/v1; the tests point it at the fake.

```bash
blokctl connection add scrapingbee --name scrapingbee --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "fetchPage", "node": "scrapingbee/fetch-page@1", "inputs": { "url": "https://example.com", "waitFor": "#app" }, "connect": { "scrapingbee": "scrapingbee" } }
```

## Use it

`examples/scrapingbee-fetch-page.json` is ejected as `workflows/v1/scrapingbee-fetch-page/scrapingbee-fetch-page.json`: `POST /scrapingbee/fetch-page` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://www.scrapingbee.com/documentation/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
