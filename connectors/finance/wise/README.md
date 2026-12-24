# wise

Read Wise balances and exchange rates, quote a transfer and set it up for somebody to pay.

| Node | What it does | Effects |
|---|---|---|
| `wise/get-rate@1` | Reads the exchange rate of a pair, now or at a moment. `{source, target, at?}` → `{rate, at}` | none |
| `wise/list-balances@1` | Lists a profile's balances. `{profileId}` → `{balances}` | none |
| `wise/create-quote@1` | Locks a rate for 30 minutes and says the fee. `{profileId, source, target, sourceAmount?, targetAmount?, recipientId?}` → `{id, rate, sourceAmount, targetAmount, fee, expiresAt}` | `wise.quote` |
| `wise/create-transfer@1` | Sets up a transfer from a quote to a recipient: no money moves until somebody pays it. A retry answers the same transfer. `{quoteId, recipientId, reference?, details?, transactionId?}` → `{id, status, sourceCurrency, sourceAmount, targetCurrency, targetAmount, rate}` | `wise.transfer` |
| `wise/get-transfer@1` | Reads where a transfer is. `{id}` → `{id, status, sourceCurrency, sourceAmount, targetCurrency, targetAmount, rate}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Wise's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`wise`, provider `wise`:

- `apiToken`: A personal or a user token (secret).
- `apiBase`: Optional. Default https://api.wise.com/2026Q4; the sandbox is https://api.wise-sandbox.com/2026Q4.

```bash
blokctl connection add wise --name wise --field apiToken=<apiToken>
```

No node pays a transfer: `create-transfer` leaves it waiting for money, and somebody funds it on Wise (or it is cancelled after 14 days). Amounts are decimals in the currency's main unit, as Wise takes them.

## Steps

```json
{ "name": "getRate", "node": "wise/get-rate@1", "inputs": { "source": "EUR", "target": "BRL" }, "connect": { "wise": "wise" } }
```

```json
{ "name": "listBalances", "node": "wise/list-balances@1", "inputs": { "profileId": "101" }, "connect": { "wise": "wise" } }
```

```json
{ "name": "createQuote", "node": "wise/create-quote@1", "inputs": { "profileId": "101", "source": "GBP", "target": "USD", "sourceAmount": 100 }, "connect": { "wise": "wise" } }
```

```json
{ "name": "createTransfer", "node": "wise/create-transfer@1", "inputs": { "quoteId": "${quote.id}", "recipientId": 8692237, "reference": "Invoice 1" }, "connect": { "wise": "wise" } }
```

```json
{ "name": "getTransfer", "node": "wise/get-transfer@1", "inputs": { "id": "16521632" }, "connect": { "wise": "wise" } }
```

## Use it

`examples/wise-get-rate.json` is ejected as `workflows/v1/wise-get-rate/wise-get-rate.json`: `POST /wise/get-rate` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.wise.com/api-reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
