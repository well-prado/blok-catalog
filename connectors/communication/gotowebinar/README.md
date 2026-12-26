# gotowebinar

Schedule webinars in GoTo Webinar, sign people up and see who came.

| Node | What it does | Effects |
|---|---|---|
| `gotowebinar/list-webinars@1` | Lists the organizer's webinars between two dates. `{from, to, page?, limit?}` → `{webinars, total, pages}` | none |
| `gotowebinar/get-webinar@1` | Reads a webinar and how many signed up. `{webinarKey}` → `{webinar, registrants, inSession}` | none |
| `gotowebinar/create-webinar@1` | Schedules a webinar. `{subject, startsAt, endsAt, description?, timezone?}` → `{status, webinarKey?}` | `gotowebinar.write` |
| `gotowebinar/add-registrant@1` | Signs somebody up for a webinar; GoTo e-mails them the link. An e-mail that is already in it is a conflict, so a repeat never signs up twice. `{webinarKey, firstName, lastName, email, phone?, organization?, jobTitle?, source?}` → `{registrantKey, joinUrl}` | `gotowebinar.write` |
| `gotowebinar/list-registrants@1` | Lists who signed up for a webinar. `{webinarKey}` → `{registrants}` | none |
| `gotowebinar/list-attendees@1` | Lists who came to a webinar and how long they stayed, over all its sessions. `{webinarKey, page?, limit?}` → `{attendees, total, pages}` | none |
| `gotowebinar/remove-registrant@1` | Takes somebody off a webinar's list. `{webinarKey, registrantKey}` → `{status}` | `gotowebinar.write` |

Errors are the catalog's common codes (STANDARD.md), the message in GoTo Webinar's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`gotowebinar`, provider `gotowebinar`:

- `accessToken`: An OAuth 2.0 access token (secret). BLOK renews it for a connected account.
- `organizerKey`: The organizer's key: the `id` that GET https://api.getgo.com/identity/v1/Users/me answers.
- `apiBase`: Optional. Default https://api.getgo.com/G2W/rest/v2; the tests point it at the fake.

```bash
blokctl connection add gotowebinar --name gotowebinar --field accessToken=<accessToken> --field organizerKey=<organizerKey>
```

Keys have 19 digits, more than a JavaScript number holds: the nodes answer and take them as text.

## Writing twice

GoTo Webinar takes no idempotency key. So `create-webinar` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "listWebinars", "node": "gotowebinar/list-webinars@1", "inputs": { "from": "2027-01-01T00:00:00Z", "to": "2027-02-01T00:00:00Z" }, "connect": { "gotowebinar": "gotowebinar" } }
```

```json
{ "name": "getWebinar", "node": "gotowebinar/get-webinar@1", "inputs": { "webinarKey": "5678901234567890123" }, "connect": { "gotowebinar": "gotowebinar" } }
```

```json
{ "name": "createWebinar", "node": "gotowebinar/create-webinar@1", "inputs": { "subject": "Demo", "startsAt": "2027-01-10T12:00:00Z", "endsAt": "2027-01-10T13:00:00Z" }, "connect": { "gotowebinar": "gotowebinar" } }
```

```json
{ "name": "addRegistrant", "node": "gotowebinar/add-registrant@1", "inputs": { "webinarKey": "5678901234567890123", "firstName": "Ana", "lastName": "Lima", "email": "ana@example.com" }, "connect": { "gotowebinar": "gotowebinar" } }
```

```json
{ "name": "listRegistrants", "node": "gotowebinar/list-registrants@1", "inputs": { "webinarKey": "5678901234567890123" }, "connect": { "gotowebinar": "gotowebinar" } }
```

```json
{ "name": "listAttendees", "node": "gotowebinar/list-attendees@1", "inputs": { "webinarKey": "5678901234567890123" }, "connect": { "gotowebinar": "gotowebinar" } }
```

```json
{ "name": "removeRegistrant", "node": "gotowebinar/remove-registrant@1", "inputs": { "webinarKey": "5678901234567890123", "registrantKey": "12" }, "connect": { "gotowebinar": "gotowebinar" } }
```

## Use it

`examples/gotowebinar-list-webinars.json` is ejected as `workflows/v1/gotowebinar-list-webinars/gotowebinar-list-webinars.json`: `POST /gotowebinar/list-webinars` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.goto.com/GoToWebinarV2) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add gotowebinar --name gotowebinar-app --field clientId=... --field clientSecret=...
blokctl connection connect gotowebinar --connector gotowebinar
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. GoTo does not send the organizer back: put its `organizerKey` (the `id` of `GET
https://api.getgo.com/identity/v1/Users/me`) in an ordinary connection with the account's name.

## Changelog

- 0.1.1: `blokctl connection connect` signs in and renews the token (Plane CAT-105).
- 0.1.0: first release.
