# securityscorecard

Read a company's security grade, what lowers it and how it changed, and keep portfolios of suppliers.

| Node | What it does | Effects |
|---|---|---|
| `securityscorecard/get-company@1` | Reads a company's grade and score. `{domain}` → `{domain, name, grade, score, industry, change30Days}` | none |
| `securityscorecard/list-factors@1` | Lists what a company's score is made of (network, patches, e-mail and so on), with the kinds of problem in each. `{domain, severity?}` → `{factors}` | none |
| `securityscorecard/list-issues@1` | Lists a company's open problems of some kinds, with where they were seen. `{domain, types}` → `{issues, total}` | none |
| `securityscorecard/list-scores@1` | Lists a company's score over time. `{domain, from?, to?, every?}` → `{scores}` | none |
| `securityscorecard/list-events@1` | Lists what changed a company's score: problems that appeared or were solved, and breaches. `{domain, from?, to?}` → `{events}` | none |
| `securityscorecard/list-portfolios@1` | Lists the portfolios: groups of companies you watch. `{}` → `{portfolios}` | none |
| `securityscorecard/list-portfolio-companies@1` | Lists a portfolio's companies with their grades. `{portfolioId, grade?}` → `{companies, total}` | none |
| `securityscorecard/create-portfolio@1` | Makes a portfolio. `{name, description?, privacy?}` → `{status, portfolioId?}` | `securityscorecard.write` |
| `securityscorecard/add-to-portfolio@1` | Puts a company in a portfolio. One already in it stays. `{portfolioId, domain}` → `{company}` | `securityscorecard.write` |
| `securityscorecard/remove-from-portfolio@1` | Takes a company out of a portfolio. `{portfolioId, domain}` → `{status}` | `securityscorecard.write` |

Errors are the catalog's common codes (STANDARD.md), the message in SecurityScorecard's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`securityscorecard`, provider `securityscorecard`:

- `apiKey`: An API token (secret): My Settings > API.
- `apiBase`: Optional. Default https://api.securityscorecard.io; the tests point it at the fake.

```bash
blokctl connection add securityscorecard --name securityscorecard --field apiKey=<apiKey>
```

## Writing twice

SecurityScorecard takes no idempotency key. So `create-portfolio` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "getCompany", "node": "securityscorecard/get-company@1", "inputs": { "domain": "example.com" }, "connect": { "securityscorecard": "securityscorecard" } }
```

```json
{ "name": "listFactors", "node": "securityscorecard/list-factors@1", "inputs": { "domain": "example.com", "severity": "high" }, "connect": { "securityscorecard": "securityscorecard" } }
```

```json
{ "name": "listIssues", "node": "securityscorecard/list-issues@1", "inputs": { "domain": "example.com", "types": [ "a", "b" ] }, "connect": { "securityscorecard": "securityscorecard" } }
```

```json
{ "name": "listScores", "node": "securityscorecard/list-scores@1", "inputs": { "domain": "example.com", "from": "2026-01-01" }, "connect": { "securityscorecard": "securityscorecard" } }
```

```json
{ "name": "listEvents", "node": "securityscorecard/list-events@1", "inputs": { "domain": "example.com", "from": "2026-01-01" }, "connect": { "securityscorecard": "securityscorecard" } }
```

```json
{ "name": "listPortfolios", "node": "securityscorecard/list-portfolios@1", "inputs": {}, "connect": { "securityscorecard": "securityscorecard" } }
```

```json
{ "name": "listPortfolioCompanies", "node": "securityscorecard/list-portfolio-companies@1", "inputs": { "portfolioId": "65f0c0ffee5a7d3b2c4e8a10", "grade": "B" }, "connect": { "securityscorecard": "securityscorecard" } }
```

```json
{ "name": "createPortfolio", "node": "securityscorecard/create-portfolio@1", "inputs": { "name": "Suppliers" }, "connect": { "securityscorecard": "securityscorecard" } }
```

```json
{ "name": "addToPortfolio", "node": "securityscorecard/add-to-portfolio@1", "inputs": { "portfolioId": "65f0c0ffee5a7d3b2c4e8a10", "domain": "example.com" }, "connect": { "securityscorecard": "securityscorecard" } }
```

```json
{ "name": "removeFromPortfolio", "node": "securityscorecard/remove-from-portfolio@1", "inputs": { "portfolioId": "65f0c0ffee5a7d3b2c4e8a10", "domain": "example.com" }, "connect": { "securityscorecard": "securityscorecard" } }
```

## Use it

`examples/securityscorecard-get-company.json` is ejected as `workflows/v1/securityscorecard-get-company/securityscorecard-get-company.json`: `POST /securityscorecard/get-company` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://securityscorecard.readme.io/reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.1 (Plane CAT-104): a wrong key is `unauthorized`, not `invalid_input` (the service answers it with a 400).
- 0.1.0: first release.
