# openrouteservice

Routes on OpenStreetMap with OpenRouteService: the way and its steps, a table of times and distances, the area reached in some minutes, addresses, and the best order of visits.

| Node | What it does | Effects |
|---|---|---|
| `openrouteservice/get-route@1` | Finds the way through two or more points: its length, time and steps. `{profile, points, language?, preference?, avoid?, steps?}` → `{meters, seconds, steps, polyline}` | none |
| `openrouteservice/get-matrix@1` | Answers the time and distance from each origin to each destination. `{profile, origins, destinations}` → `{seconds, meters}` | none |
| `openrouteservice/get-reachable-area@1` | Draws the area reached from a point in some minutes or meters. `{profile, from, minutes?, meters?, arriving?}` → `{areas}` | none |
| `openrouteservice/search-address@1` | Finds an address or a place, with its coordinates. `{text, country?, near?, limit?}` → `{places}` | none |
| `openrouteservice/find-address@1` | Finds what is at a point. `{lat, lng, limit?}` → `{places}` | none |
| `openrouteservice/plan-visits@1` | Shares visits among vehicles and puts them in the best order. `{vehicles, visits, profile?}` → `{routes, left}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in OpenRouteService's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`openrouteservice`, provider `openrouteservice`:

- `apiKey`: An API key (secret), from the account at openrouteservice.org.
- `apiBase`: Optional. Default https://api.heigit.org, where the public service lives since 2026.

```bash
blokctl connection add openrouteservice --name openrouteservice --field apiKey=<apiKey>
```

api.openrouteservice.org closed in November 2026; these nodes call its new home, api.heigit.org. The free plan has a limit a day and a minute for
each service. Show "© openrouteservice.org by HeiGIT | Map data © OpenStreetMap contributors" where you use the answers.

## Steps

```json
{ "name": "getRoute", "node": "openrouteservice/get-route@1", "inputs": { "profile": "driving-car", "points": [ { "lat": -22.9, "lng": -47.06 }, { "lat": -23.55, "lng": -46.63 } ], "language": "pt", "avoid": [ "tollways" ] }, "connect": { "openrouteservice": "openrouteservice" } }
```

```json
{ "name": "getMatrix", "node": "openrouteservice/get-matrix@1", "inputs": { "profile": "driving-car", "origins": [ { "lat": -22.9, "lng": -47.06 } ], "destinations": [ { "lat": -23.55, "lng": -46.63 }, { "lat": -22.9, "lng": -47.06 } ] }, "connect": { "openrouteservice": "openrouteservice" } }
```

```json
{ "name": "getReachableArea", "node": "openrouteservice/get-reachable-area@1", "inputs": { "profile": "foot-walking", "from": { "lat": -22.9, "lng": -47.06 }, "minutes": [ 10 ] }, "connect": { "openrouteservice": "openrouteservice" } }
```

```json
{ "name": "searchAddress", "node": "openrouteservice/search-address@1", "inputs": { "text": "Av. Paulista 1000", "country": "BR", "near": { "lat": -23.55, "lng": -46.63 }, "limit": 1 }, "connect": { "openrouteservice": "openrouteservice" } }
```

```json
{ "name": "findAddress", "node": "openrouteservice/find-address@1", "inputs": { "lat": -23.55, "lng": -46.63, "limit": 1 }, "connect": { "openrouteservice": "openrouteservice" } }
```

```json
{ "name": "planVisits", "node": "openrouteservice/plan-visits@1", "inputs": { "vehicles": [ { "id": 1, "start": { "lat": -22.9, "lng": -47.06 }, "capacity": 2, "hours": { "from": 0, "to": 28800 } } ], "visits": [ { "id": 7, "lat": -23.55, "lng": -46.63, "seconds": 300, "amount": 1 }, { "id": 8, "lat": -22.9, "lng": -47.06, "amount": 5, "between": { "from": 0, "to": 60 } } ] }, "connect": { "openrouteservice": "openrouteservice" } }
```

## Use it

`examples/openrouteservice-get-route.json` is ejected as `workflows/v1/openrouteservice-get-route/openrouteservice-get-route.json`: `POST /openrouteservice/get-route` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://openrouteservice.org/dev/#/api-docs) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
