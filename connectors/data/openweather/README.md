# openweather

Current weather and the 5-day forecast of a place, and the coordinates of a city, through the OpenWeather API.

| Node | What it does | Effects |
|---|---|---|
| `openweather/current@1` | The weather at a point now. `{lat, lon, units?, lang?}` → `{condition, description, temperature, feelsLike, humidity, windSpeed, observedAt}` | none |
| `openweather/forecast@1` | The next 5 days at a point, every 3 hours. `{lat, lon, units?, lang?}` → `{city, entries}` | none |
| `openweather/find-city@1` | Finds the coordinates of a city by name. `{name}` → `{places}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in OpenWeather's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`openweather`, provider `openweather`:

- `apiKey`: The API key (secret). OpenWeather takes it in the query string; it never appears in an error.
- `apiBase`: Optional. Default https://api.openweathermap.org; the tests point it at the fake.

```bash
blokctl connection add openweather --name openweather --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "current", "node": "openweather/current@1", "inputs": { "lat": -23.55, "lon": -46.63, "lang": "pt_br" }, "connect": { "openweather": "openweather" } }
```

```json
{ "name": "forecast", "node": "openweather/forecast@1", "inputs": { "lat": -23.55, "lon": -46.63, "lang": "pt_br" }, "connect": { "openweather": "openweather" } }
```

```json
{ "name": "findCity", "node": "openweather/find-city@1", "inputs": { "name": "São Paulo,BR" }, "connect": { "openweather": "openweather" } }
```

## Use it

`examples/openweather-current.json` is ejected as `workflows/v1/openweather-current/openweather-current.json`: `POST /openweather/current` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://openweathermap.org/api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
