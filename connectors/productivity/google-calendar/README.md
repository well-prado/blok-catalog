# google-calendar

Creates, lists, changes and deletes Google Calendar events, with a Google Meet link when asked, and asks when calendars are busy, through the
Calendar API v3 over plain `fetch` (no googleapis package).

| Node | What it does | Effects |
|---|---|---|
| `google-calendar/create-event@1` | `events.insert` (`conferenceDataVersion=1`): `{calendarId?: "primary", summary, description?, location?, start: {dateTime \| date, timeZone?}, end, attendees?: [{email, displayName?, optional?}], meet?, sendUpdates?: "all" \| "externalOnly" \| "none"}` → `{status: "created" \| "existing", eventId, eventStatus, htmlLink, iCalUID, start, end, meetUrl?, meetStatus?}` | `google-calendar.write` |
| `google-calendar/freebusy@1` | `freebusy.query`: `{timeMin, timeMax, calendarIds: [..], timeZone?}` → `{timeMin, timeMax, calendars: [{id, busy: [{start, end}], errors: [{domain, reason}]}]}`. A calendar the token cannot see comes back with `errors: [{reason: "notFound"}]`, not as a node error | `google-calendar.read` |
| `google-calendar/list-events@1` | Lists a calendar's events in a period, by start, repeated ones one by one. `{calendarId?, from, to?, query?, limit?, cursor?}` → `{events, cursor}` | none |
| `google-calendar/update-event@1` | Changes the fields given of an event; the others stay. `{calendarId?, eventId, summary?, description?, location?, start?, end?, attendees?, sendUpdates?}` → `{id, status, summary, description, location, start, end, allDay, attendees, url, meetUrl}` | `google-calendar.write` |
| `google-calendar/delete-event@1` | Deletes an event. `{calendarId?, eventId, sendUpdates?}` → `{deleted}` | `google-calendar.write` |
| `google-calendar/get-event@1` | Reads one event, with who said they are coming. `{calendarId?, eventId}` → `{event}` | none |
| `google-calendar/list-calendars@1` | Lists the calendars the account sees. `{}` → `{calendars}` | none |
| `google-calendar/list-changed-events@1` | Lists the events made, changed or cancelled since a point in time, for a workflow that runs on a schedule. `{calendarId?, syncToken?}` → `{events, syncToken}` | none |
| `google-calendar/listen@1` | Runs a workflow for each new event of a Google calendar, or each change of one. The `source` of a `stream` trigger. | `stream.source` |

Errors, in Google's words and never with the token (the catalog's common codes):

- `invalid_input`: the node refused the input before calling (start and end not both `dateTime` or both `date`;
  `timeMin` after `timeMax`), or Google answered another 4xx (400 `badRequest`, an id it cannot read).
- `unauthorized`: 401, the token expired or was revoked. Refresh it and retry.
- `forbidden`: 403 without a rate or quota reason: a token without a Calendar scope, a calendar the account may not write.
- `not_found` (create-event): 404, no such calendar for this account.
- `conflict` (create-event): Google says the event id exists (409) but the event cannot be read back.
- `quota_exceeded`: 403 `quotaExceeded` / `dailyLimitExceeded` ("Calendar usage limits exceeded"): does not clear soon.
- `rate_limited`: 429, or a 403 `rateLimitExceeded` / `userRateLimitExceeded`; the message carries `Retry-After`.
- `upstream_unavailable`: a 5xx, a dropped connection, nothing listening (then "nothing was sent").
- `timeout`: no answer in 15 s.

`rate_limited`, `upstream_unavailable` and `timeout` are `retryable` on both nodes: freebusy only reads, and
create-event is idempotent (below).

## Connection

`calendar`, provider `google`:

- `accessToken`: a Google OAuth 2.0 access token with a Calendar scope (`calendar.events` to create events,
  `calendar.readonly` or `calendar.freebusy` for freebusy). Sent only as the `Authorization: Bearer` header.
- `apiBase` (optional): the fake, or a proxy. Default `https://www.googleapis.com`.

BLOK gets and renews the token of a connected account ([Signing in](#signing-in)), of a person or, with `--grant
jwt_bearer`, of a service account. Bound by hand, a token lives about an hour.

```bash
blokctl connection add google --name google --field accessToken=<access token>
```

## Creating twice

Google Calendar lets the client choose an event's `id` (base32hex: `0-9a-v`, 5 to 1024 characters) and refuses a
second insert with that id with 409. `create-event` sends `id` = the SHA-256 hex of `ctx.stepKey` (64 hex digits, all
valid base32hex), so a step retried or replayed after a crash or a timeout reaches Google, gets 409, reads the event
with that id and answers it with `status: "existing"`. No second event, no second invitation. The Meet
`conferenceData.createRequest.requestId` is the `stepKey` too. Outside a run (no `stepKey`) the id is random.

Google keeps an id even after the event is deleted: a step whose event was deleted gets 409 and reads it back with
`eventStatus: "cancelled"`; one Google cannot read back at all answers `conflict`.

Google makes the Meet link asynchronously: `meetStatus: "pending"` means read the event again later for `meetUrl`.

## Shared code

The nodes share `nodes/v1/google-calendar/lib/client.ts` (the HTTP call, its timeout and the error mapping), a module with
`module.json` id `google-calendar/lib@1` that each contract lists in `"uses": {"modules": [..]}`, so `blokctl check` sees
no import leaving a node's folder and `blokctl node add` brings the module along.

## Use it

`examples/calendar-schedule.json` is ejected as `workflows/v1/calendar-schedule/calendar-schedule.json`: `POST
/calendar/meetings` for a signed-in caller, rate limited, every error code given a status. It books with
`create-event` and a Meet link; put a `freebusy` step before it to show the caller the busy slots first.

## Fake and tests

`fake/server.ts` is `events.insert`, `events.get` and `freebusy.query` on `kit/fake-http.ts`: calendars `primary`
and `team@example.com`, a duplicate id answers 409 `duplicate`, a wrong token 401, `NO_SCOPE_TOKEN` 403
`insufficientPermissions`, an unknown calendar 404 (and `notFound` inside a freebusy answer); a Meet request with
`conferenceDataVersion=1` gets a `hangoutLink`. A test scripts 400, 403 quota and rate reasons, 429, 5xx, a dropped
connection, and a server that never answers (with the node's timeout lowered).

Each node also carries `<name>.test.json` (the cases `blokctl test` runs in an app): input refused before calling, and
`apiBase` at `127.0.0.1:1` answering `upstream_unavailable`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token, to bind as apiBase and accessToken
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "book",
    "node": "google-calendar/create-event@1",
    "inputs": {
      "calendarId": "${request.body.calendarId}",
      "summary": "${request.body.summary}",
      "start": {
        "dateTime": "${request.body.start}"
      },
      "end": {
        "dateTime": "${request.body.end}"
      },
      "attendees": "${request.body.attendees}",
      "meet": true,
      "sendUpdates": "all"
    },
    "connect": {
      "calendar": "google"
    }
  }
]
```

## More steps

```json
{ "name": "listEvents", "node": "google-calendar/list-events@1", "inputs": { "from": "2027-01-01T00:00:00Z", "query": "demo" }, "connect": { "calendar": "calendar" } }
```

```json
{ "name": "updateEvent", "node": "google-calendar/update-event@1", "inputs": { "eventId": "e1", "location": "Room 1" }, "connect": { "calendar": "calendar" } }
```

```json
{ "name": "deleteEvent", "node": "google-calendar/delete-event@1", "inputs": { "eventId": "e1" }, "connect": { "calendar": "calendar" } }
```

## More steps

`list-changed-events` is how a cron workflow watches a calendar: the first run, with no `syncToken`, answers no event and the
position to keep. Google forgets an old position (`not_found`): the workflow starts again without one.

```json
{ "name": "getEvent", "node": "google-calendar/get-event@1", "inputs": { "eventId": "e1" }, "connect": { "calendar": "calendar" } }
```

```json
{ "name": "listCalendars", "node": "google-calendar/list-calendars@1", "inputs": {}, "connect": { "calendar": "calendar" } }
```

```json
{ "name": "listChangedEvents", "node": "google-calendar/list-changed-events@1", "inputs": { "syncToken": "s1" }, "connect": { "calendar": "calendar" } }
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add google --name google-app --field clientId=... --field clientSecret=...
blokctl connection connect calendar --connector google-calendar
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Turn on this API in the Google Cloud project of the client. While the project's consent
screen is in Testing, Google ends the sign-in after seven days: publish it, or keep it Internal to your Workspace.

## A workflow for each new item

Each look says when the next one is (`nextAt`), and from BLOK 3.0.0-beta.43 the app may sleep until then. An older BLOK keeps it running.
When the service says it was asked too often, the next look waits as long as it asked. A changed input starts from now again.

### `google-calendar/listen@1`

Runs a workflow for each new event of a Google calendar, or each change of one. It is the `source` of a `stream` trigger, run with `serve --workers` or `dev --workers`:

```json
{"trigger": {"stream": {"name": "calendar-events", "group": "app", "maxAttempts": 10, "source": {"node": "google-calendar/listen@1", "inputs": {}, "connect": {"calendar": "calendar"}}}}}
```

`${request.body}` is an event as google-calendar/list-changed-events@1 answers it. A series of events is one event. The first time it starts from now, and a crash loses and repeats none. Needs BLOK 3.0.0-beta.27. When Google no longer keeps its place, it asks for what was updated since the last look and says so in the log.

## Changelog

- 0.5.0: a source says when it looks next (`nextAt`), so that an app on BLOK 3.0.0-beta.43 may sleep until then (Plane CAT-115).
- 0.4.0: `google-calendar/listen@1`: a workflow for each new item (Plane CAT-100).
- 0.3.1: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
### 0.3.0 - 2026-12-24

- `google-calendar/get-event@1`, `google-calendar/list-calendars@1` and `google-calendar/list-changed-events@1`.

### 0.2.0 - 2026-12-24

- `google-calendar/list-events@1`, `google-calendar/update-event@1`, `google-calendar/delete-event@1`.

### 0.1.0 - 2026-12-20

- First release: `google-calendar/create-event@1` (idempotent by an event id from the step key, optional Google Meet) and `google-calendar/freebusy@1`.
