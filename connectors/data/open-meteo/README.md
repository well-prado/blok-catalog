# open-meteo

Weather from Open-Meteo, no key needed: forecast, the past back to 1940, air quality, and finding a place by its name.

| Node | What it does | Effects |
|---|---|---|
| `open-meteo/search-place@1` | Finds a town or a postal code, with its coordinates. `{name, country?, language?, limit?}` → `{places}` | none |
| `open-meteo/get-forecast@1` | Answers the weather now and up to 16 days ahead, a row for each hour or day. `{lat, lng, current?, hourly?, daily?, days?, pastDays?, timezone?, fahrenheit?}` → `{timezone, current, hourly, daily, units}` | none |
| `open-meteo/get-history@1` | Answers the weather of past days, back to 1940. `{lat, lng, from, to, hourly?, daily?, timezone?}` → `{timezone, hourly, daily, units}` | none |
| `open-meteo/get-air-quality@1` | Answers the air's pollution and pollen, now and up to 7 days ahead. `{lat, lng, current?, hourly?, days?, timezone?}` → `{timezone, current, hourly, units}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Open-Meteo's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`open-meteo`, provider `open-meteo`, optional: without it the nodes call the public API:

- `apiKey`: A customer key (secret), for commercial use.
- `apiBase`: Optional. Default https://api.open-meteo.com; the tests point it at the fake.

```bash
blokctl connection add open-meteo --name open-meteo 
```

The free API is for non-commercial use, up to 10,000 calls a day by address: apps behind a shared address share that limit. The data is CC BY 4.0:
name Open-Meteo where you show it. Each page of the documentation lists the variables.

## Steps

```json
{ "name": "searchPlace", "node": "open-meteo/search-place@1", "inputs": { "name": "Campinas", "country": "BR", "language": "pt", "limit": 1 }, "connect": { "open-meteo": "open-meteo" } }
```

```json
{ "name": "getForecast", "node": "open-meteo/get-forecast@1", "inputs": { "lat": -22.9, "lng": -47.06, "current": [ "temperature_2m" ], "hourly": [ "temperature_2m" ], "daily": [ "precipitation_sum" ], "days": 1 }, "connect": { "open-meteo": "open-meteo" } }
```

```json
{ "name": "getHistory", "node": "open-meteo/get-history@1", "inputs": { "lat": -22.9, "lng": -47.06, "from": "2026-02-02", "to": "2026-02-02", "hourly": [ "temperature_2m" ], "daily": [ "precipitation_sum" ] }, "connect": { "open-meteo": "open-meteo" } }
```

```json
{ "name": "getAirQuality", "node": "open-meteo/get-air-quality@1", "inputs": { "lat": -22.9, "lng": -47.06, "current": [ "us_aqi" ] }, "connect": { "open-meteo": "open-meteo" } }
```

## Use it

`examples/open-meteo-search-place.json` is ejected as `workflows/v1/open-meteo-search-place/open-meteo-search-place.json`: `POST /open-meteo/search-place` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://open-meteo.com/en/docs) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
