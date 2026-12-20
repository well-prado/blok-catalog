# google-maps

Geocodes addresses and coordinates, and computes distance and travel time matrices, with the Google Maps Platform.

| Node | What it does | Effects |
|---|---|---|
| `google-maps/geocode@1` | Geocoding API `GET /maps/api/geocode/json`: `{address}` or `{lat, lng}` (+ `language?`, `region?`) → `{lat, lng, formatted, components: {streetNumber, route, neighborhood, city, state, stateCode, postalCode, country, countryCode}}` (the first result). Implements `geo/geocode@1`. | `google-maps.read` |
| `google-maps/distance@1` | Routes API `POST /distanceMatrix/v2:computeRouteMatrix`: `{origins[], destinations[], travelMode?, trafficAware?, language?}` (each place `{address}` or `{lat, lng}`, up to 25 per side) → `{elements: [{origin, destination, status: "ok" \| "no_route" \| "error", distanceMeters, durationSeconds, message?}]}`, sorted by origin then destination | `google-maps.read` |

Errors (common codes): `invalid_input` (refused before sending, or Google's `INVALID_REQUEST`/400), `unauthorized` (a
wrong or missing key: `REQUEST_DENIED` naming the key, or Routes' `API_KEY_INVALID`), `forbidden` (`REQUEST_DENIED`
for any other reason, such as the API not enabled for the key; Routes' 403), `not_found` (geocode only:
`ZERO_RESULTS`), `quota_exceeded` (geocode only: `OVER_DAILY_LIMIT`, billing or the daily cap), `rate_limited`
(`OVER_QUERY_LIMIT`, Routes' 429), `upstream_unavailable` (`UNKNOWN_ERROR`, a 5xx, no answer, a dropped connection),
`timeout` (no answer in 10 s). `rate_limited`, `upstream_unavailable` and `timeout` are retryable: both nodes only read.

## Why the Routes API for distance

Google made the Distance Matrix API "Legacy" on 1 March 2025: a project that had not enabled it before can no longer
turn it on, and it gets no new features. `computeRouteMatrix` in the Routes API is its replacement. It also takes the
key in the `X-Goog-Api-Key` header instead of the URL, answers only the fields the `X-Goog-FieldMask` asks for
(`originIndex,destinationIndex,status,condition,distanceMeters,duration`, the cheapest SKU), and gives the distance
as whole metres and the duration as `"123s"`, which the node rounds to whole seconds. Routes leaves zero values out
(proto3 JSON): an absent index or distance is 0. Routes answers elements in no set order; the node sorts them. A pair
with no route is `status: "no_route"`, a pair Google could not compute (a waypoint it could not geocode) is
`status: "error"` with Google's message: the rest of the matrix still comes back. `trafficAware: true` asks for
`TRAFFIC_AWARE` (billed as Advanced); otherwise DRIVE and TWO_WHEELER use `TRAFFIC_UNAWARE`.

Geocoding has no header form for the key, so it travels in the query string; the node never puts the URL or the key
in an error.

## Connection

`googleMaps`, provider `google-maps`:

- `apiKey`: a Maps Platform API key with the Geocoding API and the Routes API enabled. Restrict it to those APIs.
- `apiBase` (optional): one base for both APIs (a proxy, or the fake). Default `https://maps.googleapis.com` for
  Geocoding and `https://routes.googleapis.com` for Routes.

```bash
blokctl connection add google-maps --name googleMaps --field apiKey=<api key>
```

## Calling twice

Both nodes only read: a retry or a replay repeats a billed lookup and nothing else, so `timeout` is retryable too.

## Use it

`examples/google-maps-distance.json` is ejected as `workflows/v1/google-maps-distance/google-maps-distance.json`:
`POST /geo/delivery-distance` for a signed-in caller geocodes `address` and answers the driving distance from a store.
Rate limited, every error code given a status. Both nodes share `nodes/v1/google-maps/lib/` (the HTTP call and the
error mapping), a module with `module.json` (`google-maps/lib@1`) that each contract names in `"uses"`, so
`blokctl check` sees the import as declared. `blokctl check` and `blokctl test` pass in a scratch app.

## Fake and tests

`fake/server.ts` is both APIs on `kit/fake-http.ts`: a wrong key answers `REQUEST_DENIED` ("The provided API key is
invalid.") on Geocoding and 400 `API_KEY_INVALID` on Routes; "Atlantis" is `ZERO_RESULTS` and has no route; any other
address is Av. Paulista, 1578; the matrix is made up (1 km and 2 min per index step), with zero values left out and
elements in reverse order, as Routes may answer. A test scripts the other statuses, 4xx, 429, 5xx or a dropped
connection. `<node>.test.json` beside each contract holds the cases `blokctl test` runs without the network.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key, to bind as apiBase and apiKey
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "place",
    "node": "google-maps/geocode@1",
    "inputs": {
      "address": "${request.body.address}",
      "region": "br",
      "language": "pt-BR"
    },
    "connect": {
      "googleMaps": "googleMaps"
    }
  },
  {
    "name": "route",
    "node": "google-maps/distance@1",
    "inputs": {
      "origins": [
        {
          "lat": -23.5613,
          "lng": -46.6565
        }
      ],
      "destinations": [
        {
          "lat": "${place.lat}",
          "lng": "${place.lng}"
        }
      ],
      "travelMode": "DRIVE"
    },
    "connect": {
      "googleMaps": "googleMaps"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- First version: `google-maps/geocode@1` (Geocoding API, address and reverse, implements `geo/geocode@1`) and `google-maps/distance@1` (Routes API computeRouteMatrix).
