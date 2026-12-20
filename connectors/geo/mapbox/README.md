# mapbox

Geocodes addresses and reverse-geocodes coordinates with the Mapbox Geocoding API v6.

| Node | What it does | Effects |
|---|---|---|
| `mapbox/geocode@1` | `GET /search/geocode/v6/forward?q=` for `{address}` (+ `country?`), or `GET /search/geocode/v6/reverse?longitude=&latitude=` for `{lat, lng}`; `language?` on both → `{lat, lng, formatted, components: {streetNumber, route, neighborhood, city, state, stateCode, postalCode, country, countryCode}}` from the first feature. Implements `geo/geocode@1`, so it swaps with `google-maps/geocode@1`. | `mapbox.read` |

`formatted` is the feature's `full_address` (else `name, place_formatted`); `components` come from
`properties.context` (`place` is the city, `neighborhood` else `locality` the neighborhood, `region.region_code` the
state code). Mapbox has no `ZERO_RESULTS` status: an empty `features` list is `not_found`.

Errors (common codes): `invalid_input` (refused before sending, or Mapbox's 422 and other 4xx), `unauthorized` (401:
no or a wrong token), `forbidden` (403: a token restricted to other URLs or scopes), `not_found` (no feature),
`rate_limited` (429, with the seconds until `X-Rate-Limit-Reset`), `upstream_unavailable` (5xx, no answer, a dropped
connection), `timeout` (no answer in 10 s). `rate_limited`, `upstream_unavailable` and `timeout` are retryable.

Mapbox's terms let you keep (store) results only with the permanent endpoint (`permanent=true`, billed apart); this
node uses the temporary one, so cache what it answers only for the session that asked.

## Connection

`mapbox`, provider `mapbox`:

- `accessToken`: a Mapbox access token. Mapbox takes it only in the query string; the node never puts the URL or the
  token in an error. Use a token made for this server, not the one your web map ships.
- `apiBase` (optional): default `https://api.mapbox.com`; the tests point it at the fake.

```bash
blokctl connection add mapbox --name mapbox --field accessToken=<token>
```

## Calling twice

The node only reads: a retry repeats a billed lookup and nothing else, so `timeout` is retryable too.

## Use it

`examples/mapbox-geocode.json` is ejected as `workflows/v1/mapbox-geocode/mapbox-geocode.json`: `POST /geo/geocode`
for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is forward and reverse on `kit/fake-http.ts`: no or a wrong token answers 401 (`Not Authorized - No
Token` / `Invalid Token`), forward without `q` 422, "Atlantis" and the point 0,0 an empty collection, any other
address or point Avenida Paulista 1578 with its full context. A test scripts 403, 422, 429, 5xx or a dropped
connection. `geocode.test.json` holds the cases `blokctl test` runs without the network.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "place",
    "node": "mapbox/geocode@1",
    "inputs": {
      "address": "${request.body.address}",
      "country": "br",
      "language": "pt"
    },
    "connect": {
      "mapbox": "mapbox"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- First version: `mapbox/geocode@1` (Geocoding v6 forward and reverse, implements `geo/geocode@1`).
