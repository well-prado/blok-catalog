# strava

Read an athlete's Strava activities and add one by hand.

| Node | What it does | Effects |
|---|---|---|
| `strava/list-activities@1` | Lists the athlete's activities, a page at a time. `{after?, before?, limit?, page?}` → `{activities}` | none |
| `strava/create-activity@1` | Adds an activity by hand. `{name, sport, startedAt, elapsedTime, distance?, description?, commute?, indoor?}` → `{status, activity?}` | `strava.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Strava's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`strava`, provider `strava`:

- `accessToken`: The athlete's OAuth 2.0 access token (secret) with activity:read, and activity:write to create. It lasts 6 hours; BLOK renews it for a connected account.
- `apiBase`: Optional. Default https://www.strava.com/api/v3; the tests point it at the fake.

```bash
blokctl connection add strava --name strava --field accessToken=<accessToken>
```

## Writing twice

Strava takes no idempotency key. So `create-activity` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "listActivities", "node": "strava/list-activities@1", "inputs": { "after": 1767225600 }, "connect": { "strava": "strava" } }
```

```json
{ "name": "createActivity", "node": "strava/create-activity@1", "inputs": { "name": "Morning Run", "sport": "Run", "startedAt": "2026-01-01T06:00:00", "elapsedTime": 1600, "commute": true }, "connect": { "strava": "strava" } }
```

## Use it

`examples/strava-list-activities.json` is ejected as `workflows/v1/strava-list-activities/strava-list-activities.json`: `POST /strava/list-activities` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.strava.com/docs/reference/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add strava --name strava-app --field clientId=... --field clientSecret=...
blokctl connection connect strava --connector strava
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. The person may untick a scope in Strava's page; a Node that needs it then fails.
Activities marked Only Me need `activity:read_all`: add it in blok.json.

## Changelog

- 0.1.2: `blokctl connection connect` signs in and renews the token (Plane CAT-105).
- 0.1.0: first release.
