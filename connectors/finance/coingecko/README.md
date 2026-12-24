# coingecko

Read cryptocurrency prices and market data from CoinGecko.

| Node | What it does | Effects |
|---|---|---|
| `coingecko/get-prices@1` | Reads the price of coins in one or more currencies. `{coins, currencies}` → `{prices}` | none |
| `coingecko/list-markets@1` | Lists coins by market value, with price, volume and change, a page at a time. `{currency, coins?, category?, limit?, page?}` → `{coins}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in CoinGecko's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`coingecko`, provider `coingecko`, optional: without it the nodes call the public API:

- `demoKey`: Optional. A free Demo API key (secret); without a key the public limits are low.
- `proKey`: Optional. A paid plan's API key (secret): it uses pro-api.coingecko.com.
- `apiBase`: Optional. Default https://api.coingecko.com/api/v3; the tests point it at the fake.

```bash
blokctl connection add coingecko --name coingecko 
```

## Steps

```json
{ "name": "getPrices", "node": "coingecko/get-prices@1", "inputs": { "coins": [ "bitcoin" ], "currencies": [ "brl" ] }, "connect": { "coingecko": "coingecko" } }
```

```json
{ "name": "listMarkets", "node": "coingecko/list-markets@1", "inputs": { "currency": "usd", "limit": 1 }, "connect": { "coingecko": "coingecko" } }
```

## Use it

`examples/coingecko-get-prices.json` is ejected as `workflows/v1/coingecko-get-prices/coingecko-get-prices.json`: `POST /coingecko/get-prices` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.coingecko.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
