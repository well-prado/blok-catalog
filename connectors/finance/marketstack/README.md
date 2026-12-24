# marketstack

Read the end-of-day prices of stocks from exchanges around the world with marketstack.

| Node | What it does | Effects |
|---|---|---|
| `marketstack/latest-prices@1` | Reads the last closed day of up to 100 stocks. `{symbols}` → `{prices}` | none |
| `marketstack/price-history@1` | Reads the closed days of a stock, the newest first, a page at a time. `{symbol, from?, to?, limit?, offset?}` → `{prices, total}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in marketstack's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`marketstack`, provider `marketstack`:

- `accessKey`: The API access key (secret).
- `apiBase`: Optional. Default https://api.marketstack.com/v2; the tests point it at the fake.

```bash
blokctl connection add marketstack --name marketstack --field accessKey=<accessKey>
```

## Steps

```json
{ "name": "latestPrices", "node": "marketstack/latest-prices@1", "inputs": { "symbols": [ "AAPL" ] }, "connect": { "marketstack": "marketstack" } }
```

```json
{ "name": "priceHistory", "node": "marketstack/price-history@1", "inputs": { "symbol": "AAPL", "from": "2026-01-01" }, "connect": { "marketstack": "marketstack" } }
```

## Use it

`examples/marketstack-latest-prices.json` is ejected as `workflows/v1/marketstack-latest-prices/marketstack-latest-prices.json`: `POST /marketstack/latest-prices` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.apilayer.com/marketstack/docs/marketstack-api-v2-v-2-0-0) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
