# brandfetch

Find a company's logos, colors, fonts and description by its domain with Brandfetch.

| Node | What it does | Effects |
|---|---|---|
| `brandfetch/get-brand@1` | Reads a brand by its domain. `{domain}` → `{name, domain, description, logos, colors, fonts, links}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Brandfetch's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`brandfetch`, provider `brandfetch`:

- `apiKey`: An API key (secret).
- `apiBase`: Optional. Default https://api.brandfetch.io/v2; the tests point it at the fake.

```bash
blokctl connection add brandfetch --name brandfetch --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "getBrand", "node": "brandfetch/get-brand@1", "inputs": { "domain": "acme.com" }, "connect": { "brandfetch": "brandfetch" } }
```

## Use it

`examples/brandfetch-get-brand.json` is ejected as `workflows/v1/brandfetch-get-brand/brandfetch-get-brand.json`: `POST /brandfetch/get-brand` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.brandfetch.com/brand-api/overview) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
