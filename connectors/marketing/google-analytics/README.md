# google-analytics

Run Google Analytics 4 reports, by period or in real time, through the Analytics Data API. To send events, see the ga4 connector.

| Node | What it does | Effects |
|---|---|---|
| `google-analytics/run-report@1` | Runs a report over a period. `{propertyId, metrics, dimensions?, limit?, from, to, orderBy?, offset?}` → `{rows, total}` | none |
| `google-analytics/run-realtime-report@1` | Reports the last 30 minutes. `{propertyId, metrics, dimensions?, limit?}` → `{rows, total}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in the Google Analytics Data API's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. A 403 whose reason is a rate limit is `rate_limited`, a spent daily quota `quota_exceeded`.

## Connection

`google`, provider `google`:

- `accessToken`: A Google OAuth 2.0 access token with analytics.readonly (secret). BLOK renews it for a connected account.
- `apiBase`: Optional. Default https://analyticsdata.googleapis.com; the tests point it at the fake.

```bash
blokctl connection add google --name google --field accessToken=<accessToken>
```

## Steps

```json
{ "name": "runReport", "node": "google-analytics/run-report@1", "inputs": { "propertyId": "123", "metrics": [ "activeUsers" ], "dimensions": [ "country" ], "from": "7daysAgo", "to": "yesterday", "orderBy": "activeUsers" }, "connect": { "google": "google" } }
```

```json
{ "name": "runRealtimeReport", "node": "google-analytics/run-realtime-report@1", "inputs": { "propertyId": "123", "metrics": [ "activeUsers" ], "dimensions": [ "country" ] }, "connect": { "google": "google" } }
```

## Use it

`examples/google-analytics-run-report.json` is ejected as `workflows/v1/google-analytics-run-report/google-analytics-run-report.json`: `POST /google-analytics/run-report` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.google.com/analytics/devguides/reporting/data/v1) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add google --name google-app --field clientId=... --field clientSecret=...
blokctl connection connect google --connector google-analytics
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Turn on this API in the Google Cloud project of the client. While the project's consent
screen is in Testing, Google ends the sign-in after seven days: publish it, or keep it Internal to your Workspace.

## Changelog

- 0.1.3: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.1.0: first release.
