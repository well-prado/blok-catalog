# calendly

List Calendly events, invitees, event types and free times, book and cancel, make a link that books once, and check Calendly's webhooks.

| Node | What it does | Effects |
|---|---|---|
| `calendly/list-event-types@1` | Lists the kinds of meeting that can be booked. `{everyone?, limit?, pageToken?}` → `{eventTypes, pageToken}` | none |
| `calendly/list-free-times@1` | Lists the times an event type can be booked, within 31 days. `{eventTypeUri, from, to}` → `{times}` | none |
| `calendly/book-event@1` | Books a time for somebody, as if they had done it themselves. `{eventTypeUri, startsAt, name, email, timezone, location?}` → `{status, eventUri?, inviteeUri?, cancelUrl?, rescheduleUrl?}` | `calendly.write` |
| `calendly/list-events@1` | Lists booked events by time, person or state. `{everyone?, from?, to?, inviteeEmail?, status?, limit?, pageToken?}` → `{events, pageToken}` | none |
| `calendly/list-invitees@1` | Lists who booked an event, with their answers. `{eventUri, limit?, pageToken?}` → `{invitees, pageToken}` | none |
| `calendly/cancel-event@1` | Cancels an event and tells who booked it. One already cancelled is refused. `{eventUri, reason?}` → `{status}` | `calendly.write` |
| `calendly/create-booking-link@1` | Makes a link that books an event type once. `{eventTypeUri}` → `{url}` | `calendly.write` |
| `calendly/verify-webhook@1` | Checks the Calendly-Webhook-Signature of a webhook and answers its event: somebody booked, or cancelled. `{signature, body}` → `{type, at, payload}` | none |
| `calendly/ensure-webhook@1` | Leaves one webhook of a person or the whole organization at an address, however many times it runs. `{url, everyone?, events, renew?, webhookId?}` → `{status, webhookId}` | `calendly.webhook` |
| `calendly/delete-webhook@1` | Deletes a webhook by its id, or every one at a url. `{webhookId?, url?, everyone?}` → `{deleted}` | `calendly.webhook` |

Errors are the catalog's common codes (STANDARD.md), the message in Calendly's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## The webhook registers itself

`ensure-webhook` leaves one webhook at the address, whether it runs once or a hundred times. The connection's webhookSecret is its signing key. Calendly changes nothing in place: another url, other events or a missing webhookId make a new one and delete the old.

```json
{"name": "webhook", "node": "calendly/ensure-webhook@1", "inputs": {"url": "${env.BLOK_PUBLIC_URL}/hooks/calendly", "events": ["invitee.created"], "webhookId": "${kept.rows.0.webhook_id}"}, "connect": {"calendly": "calendly"}}
```

Keep the `webhookId` in a table, one row for each environment, and give the id back on the next run: a new domain then moves the same
webhook, and a preview makes one of its own instead of taking production's. Any other webhook at the same url is deleted: the address
is this step's alone. The recipe `service-webhooks` has the table, the hourly check and the run at publish.

## Connection

`calendly`, provider `calendly`:

- `token`: A personal access token, or an OAuth access token (secret).
- `webhookSecret`: Optional. The signing_key given when the webhook was made (secret), for verify-webhook.
- `apiBase`: Optional. Default https://api.calendly.com; the tests point it at the fake.

```bash
blokctl connection add calendly --name calendly --field token=<token>
```

`book-event` and the webhooks need a paid Calendly plan.

## Writing twice

Calendly takes no idempotency key. So `book-event` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_booked"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "listEventTypes", "node": "calendly/list-event-types@1", "inputs": {}, "connect": { "calendly": "calendly" } }
```

```json
{ "name": "listFreeTimes", "node": "calendly/list-free-times@1", "inputs": { "eventTypeUri": "https://api.calendly.com/event_types/t1", "from": "2027-01-10T00:00:00Z", "to": "2027-01-12T00:00:00Z" }, "connect": { "calendly": "calendly" } }
```

```json
{ "name": "bookEvent", "node": "calendly/book-event@1", "inputs": { "eventTypeUri": "https://api.calendly.com/event_types/t1", "startsAt": "2027-01-10T12:00:00Z", "name": "Ana", "email": "ana@example.com", "timezone": "America/Sao_Paulo" }, "connect": { "calendly": "calendly" } }
```

```json
{ "name": "listEvents", "node": "calendly/list-events@1", "inputs": { "from": "2027-01-01T00:00:00Z", "everyone": true }, "connect": { "calendly": "calendly" } }
```

```json
{ "name": "listInvitees", "node": "calendly/list-invitees@1", "inputs": { "eventUri": "https://api.calendly.com/scheduled_events/e1" }, "connect": { "calendly": "calendly" } }
```

```json
{ "name": "cancelEvent", "node": "calendly/cancel-event@1", "inputs": { "eventUri": "https://api.calendly.com/scheduled_events/e1", "reason": "Sick" }, "connect": { "calendly": "calendly" } }
```

```json
{ "name": "createBookingLink", "node": "calendly/create-booking-link@1", "inputs": { "eventTypeUri": "https://api.calendly.com/event_types/t1" }, "connect": { "calendly": "calendly" } }
```

```json
{ "name": "verifyWebhook", "node": "calendly/verify-webhook@1", "inputs": { "signature": "${request.headers.calendly-webhook-signature}", "body": "${request.rawBody}" }, "connect": { "calendly": "calendly" } }
```

## Use it

`examples/calendly-list-event-types.json` is ejected as `workflows/v1/calendly-list-event-types/calendly-list-event-types.json`: `POST /calendly/list-event-types` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.calendly.com/api-docs) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
