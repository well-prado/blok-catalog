# twelve-data

Prices of stocks, currencies, crypto and funds from Twelve Data: the quote now, the past by minute or day, exchange rates and symbols.

| Node | What it does | Effects |
|---|---|---|
| `twelve-data/get-quote@1` | Answers the last price of a symbol and how the day went. `{symbol, exchange?}` → `{symbol, name, exchange, currency, price, open, high, low, volume, previousClose, changePercent, marketOpen, at}` | none |
| `twelve-data/get-prices@1` | Answers past prices, newest first, up to 5,000. `{symbol, exchange?, interval, count?, from?, to?, timezone?}` → `{symbol, currency, prices}` | none |
| `twelve-data/convert-currency@1` | Answers the rate between two currencies, and an amount converted. For billing, keep the rate you used. `{from, to, amount?}` → `{rate, amount, at}` | none |
| `twelve-data/search-symbol@1` | Finds the symbol of a company, fund or currency. `{text, limit?}` → `{symbols}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Twelve Data's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`twelve-data`, provider `twelve-data`:

- `apiKey`: Your API key (secret), from the dashboard.
- `apiBase`: Optional. Default https://api.twelvedata.com; the tests point it at the fake.

```bash
blokctl connection add twelve-data --name twelve-data --field apiKey=<apiKey>
```

Each call spends credits; the free plan has 8 a minute and 800 a day. Prices are for information: they may be delayed, and showing them to others
needs a plan that allows it.

## Steps

```json
{ "name": "getQuote", "node": "twelve-data/get-quote@1", "inputs": { "symbol": "AAPL" }, "connect": { "twelve-data": "twelve-data" } }
```

```json
{ "name": "getPrices", "node": "twelve-data/get-prices@1", "inputs": { "symbol": "AAPL", "interval": "1day", "count": 1 }, "connect": { "twelve-data": "twelve-data" } }
```

```json
{ "name": "convertCurrency", "node": "twelve-data/convert-currency@1", "inputs": { "from": "USD", "to": "BRL", "amount": 2 }, "connect": { "twelve-data": "twelve-data" } }
```

```json
{ "name": "searchSymbol", "node": "twelve-data/search-symbol@1", "inputs": { "text": "Petrobras", "limit": 1 }, "connect": { "twelve-data": "twelve-data" } }
```

## Use it

`examples/twelve-data-get-quote.json` is ejected as `workflows/v1/twelve-data-get-quote/twelve-data-get-quote.json`: `POST /twelve-data/get-quote` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://twelvedata.com/docs) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
