# zoom

Create, delete and list Zoom meetings, and check Zoom webhooks, through the Zoom API v2.

| Node | What it does | Effects |
|---|---|---|
| `zoom/create-meeting@1` | Schedules a meeting and answers its join link. `{topic, startsAt, minutes?, timeZone?, agenda?, hostId?, waitingRoom?, record?}` → `{status, id?, joinUrl?, startUrl?, password?}` | `zoom.meeting` |
| `zoom/delete-meeting@1` | Cancels a meeting, telling the registrants if asked. `{meetingId, notify?}` → `{id}` | `zoom.meeting` |
| `zoom/list-meetings@1` | Lists a user's meetings, a page at a time. `{hostId?, type?, limit?, cursor?}` → `{meetings, cursor}` | none |
| `zoom/verify-webhook@1` | Checks a Zoom webhook's x-zm-signature over the raw body, refuses one older than 5 minutes, and makes the reply Zoom's URL validation asks for. `{signature, timestamp, body}` → `{type, event, validation}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Zoom's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`zoom`, provider `zoom`:

- `accessToken`: An OAuth or Server-to-Server OAuth access token with the meeting scopes (secret). BLOK renews it for a connected account.
- `webhookSecret`: The app's webhook secret token, for verify-webhook (secret).
- `apiBase`: Optional. Default https://api.zoom.us; the tests point it at the fake.

```bash
blokctl connection add zoom --name zoom --field accessToken=<accessToken>
```

## Writing twice

Zoom takes no idempotency key. So `create-meeting` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createMeeting", "node": "zoom/create-meeting@1", "inputs": { "topic": "Demo", "startsAt": "2027-01-10T14:00:00", "timeZone": "America/Sao_Paulo", "minutes": 30 }, "connect": { "zoom": "zoom" } }
```

```json
{ "name": "deleteMeeting", "node": "zoom/delete-meeting@1", "inputs": { "meetingId": "85746065", "notify": true }, "connect": { "zoom": "zoom" } }
```

```json
{ "name": "listMeetings", "node": "zoom/list-meetings@1", "inputs": {}, "connect": { "zoom": "zoom" } }
```

```json
{ "name": "verifyWebhook", "node": "zoom/verify-webhook@1", "inputs": { "signature": "${request.headers.x-zm-signature}", "timestamp": "${request.headers.x-zm-request-timestamp}", "body": "${request.rawBody}" }, "connect": { "zoom": "zoom" } }
```

## Use it

`examples/zoom-create-meeting.json` is ejected as `workflows/v1/zoom-create-meeting/zoom-create-meeting.json`: `POST /zoom/create-meeting` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.zoom.us/docs/api/meetings/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add zoom --name zoom-app --field clientId=... --field clientSecret=...
blokctl connection connect zoom --connector zoom
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. The scopes are those of an app each user adds. An app for a whole account takes the same
names with `:admin` at the end.

## Changelog

- 0.1.4: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.1.0: first release.
