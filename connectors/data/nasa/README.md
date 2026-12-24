# nasa

Read NASA's astronomy picture of the day and the asteroids that pass near the Earth.

| Node | What it does | Effects |
|---|---|---|
| `nasa/picture-of-the-day@1` | Reads the astronomy picture of a day, with its explanation. `{date?}` → `{date, title, explanation, mediaType, url, hdUrl, copyright}` | none |
| `nasa/near-earth-objects@1` | Lists the asteroids that pass near the Earth in up to 7 days, by date. `{startDate, endDate?}` → `{objects}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in NASA's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`nasa`, provider `nasa`:

- `apiKey`: A free key from api.nasa.gov (secret). DEMO_KEY works for a few calls a day.
- `apiBase`: Optional. Default https://api.nasa.gov; the tests point it at the fake.

```bash
blokctl connection add nasa --name nasa --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "pictureOfTheDay", "node": "nasa/picture-of-the-day@1", "inputs": { "date": "2026-01-01" }, "connect": { "nasa": "nasa" } }
```

```json
{ "name": "nearEarthObjects", "node": "nasa/near-earth-objects@1", "inputs": { "startDate": "2026-01-01", "endDate": "2026-01-01" }, "connect": { "nasa": "nasa" } }
```

## Use it

`examples/nasa-picture-of-the-day.json` is ejected as `workflows/v1/nasa-picture-of-the-day/nasa-picture-of-the-day.json`: `POST /nasa/picture-of-the-day` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://api.nasa.gov) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
