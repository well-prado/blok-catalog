# openexchangerates

Reads the latest currency exchange rates from Open Exchange Rates.

| Node | What it does | Effects |
|---|---|---|
| `openexchangerates/rates@1` | `GET /api/latest.json`: `{base?, symbols?}` → `{base, timestamp, date, rates: [{currency, rate}], rate?}`: units of `currency` for one unit of `base`, sorted by currency; `rate` holds the one rate when exactly one symbol was asked for | `openexchangerates.read` |

Errors (common codes): `invalid_input` (a base or symbol that is not a 3-letter code, refused before sending; a
symbol Open Exchange Rates does not have; `invalid_base`), `unauthorized` (`missing_app_id`, `invalid_app_id`),
`forbidden` (`not_allowed`: a feature the plan lacks, such as a base other than USD on the free plan),
`quota_exceeded` (`access_restricted`: the plan's monthly requests are used up, or the account is suspended),
`rate_limited` (any other 429, with `Retry-After`), `upstream_unavailable` (5xx, no answer, a dropped connection),
`timeout` (no answer in 10 s). `rate_limited`, `upstream_unavailable` and `timeout` are retryable. The node maps by
the answer's `message` code first, then by HTTP status.

## Why a decimal string

A rate feeds money: `amount × rate`, then rounded to cents. A JSON number becomes a binary float in JavaScript (and
most languages), and a float cannot hold most decimals: `5.432109` is really `5.43210899999999…`. That drift is small
but it is not the published rate, and it can flip a rounding. So the node never takes a rate through
`JSON.parse`: it reads each rate from the answer's own text, digit for digit, and passes it on as a plain decimal
string (`"5.432109"`; an exponent such as `1.0234e-5` written out as `"0.000010234"`). A scaled integer would need a
scale chosen for every currency (BTC needs far more digits than BRL) and a second field to carry it; a decimal string
carries its own scale and is what a decimal library (and `money/convert`) takes. Convert with decimal arithmetic or
integer cents, never `Number(rate)` times a float amount.

`timestamp` is when Open Exchange Rates published the rates (hourly or better, by plan), not when you asked; `date` is
the same moment in ISO 8601.

## Connection

`openexchangerates`, provider `openexchangerates`:

- `appId`: the App ID. It travels in the `Authorization: Token <app id>` header, which Open Exchange Rates accepts as
  well as `?app_id=`; so it is never in a URL (or a proxy's log of one), and never in an error.
- `apiBase` (optional): default `https://openexchangerates.org`; the tests point it at the fake.

```bash
blokctl connection add openexchangerates --name openexchangerates --field appId=<app id>
```

## Calling twice

The node only reads: a retry repeats a request and nothing else (it counts against the plan's monthly requests), so
`timeout` is retryable too. Rates change at most hourly on most plans: cache them rather than calling per order.

## Use it

`examples/openexchangerates-rate.json` is ejected as `workflows/v1/openexchangerates-rate/openexchangerates-rate.json`:
`POST /fx/rate` for a signed-in caller answers `${fx.rate}` for `currency`. Rate limited, every error code given a
status.

## Fake and tests

`fake/server.ts` is `GET /api/latest.json` on `kit/fake-http.ts`, writing its answer as raw text so a rate keeps the
digits it was given (`BTC` in exponent form): no App ID answers 401 `missing_app_id`, a wrong one 401
`invalid_app_id`, a base other than USD 403 `not_allowed`; `symbols` filters. A test scripts `access_restricted`,
`invalid_base`, 429, 5xx or a dropped connection. `rates.test.json` holds the cases `blokctl test` runs without the
network.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and App ID
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "fx",
    "node": "openexchangerates/rates@1",
    "inputs": {
      "symbols": [
        "${request.body.currency}"
      ]
    },
    "connect": {
      "openexchangerates": "openexchangerates"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- First version: `openexchangerates/rates@1` (GET /api/latest.json; each rate a decimal string as published).
