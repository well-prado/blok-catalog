# calcom

Lists Cal.com bookings through the API v2 and checks that a webhook really comes from Cal.com.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `calcom/list-bookings@1` | `GET /v2/bookings` with `cal-api-version: 2024-08-13`: `{status?: ["upcoming" \| "recurring" \| "past" \| "cancelled" \| "unconfirmed"], attendeeEmail?, eventTypeId?, afterStart?, beforeEnd?, sortStart?: "asc" \| "desc", take?: 1-250 (100), skip?: 0}` → `{bookings: [{id, uid, title, status, start, end, duration?, eventTypeId?, meetingUrl?, location?, attendees: [{name, email, timeZone?}], hosts: [{name, email}]}], totalItems, hasNextPage, nextSkip?}` | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `rate_limited`, `upstream_unavailable`, `timeout` | `calcom.read` |
| `calcom/verify-webhook@1` | `{payload: <raw body>, signature: <X-Cal-Signature-256>}` → `{valid: true, event, createdAt, payload}` or `{valid: false}` | none | none |
| `calcom/ensure-webhook@1` | Leaves one webhook of the user at an address, however many times it runs. `{url, events, webhookId?}` → `{status, webhookId}` | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `rate_limited`, `upstream_unavailable` | `calcom.webhook` |
| `calcom/delete-webhook@1` | Deletes a webhook by its id, or every one at a url. `{webhookId?, url?}` → `{deleted}` | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `rate_limited`, `upstream_unavailable` | `calcom.webhook` |

`list-bookings` errors, in Cal.com's words and never with the key: `invalid_input` (the node refused `afterStart`
after `beforeEnd`, or Cal.com's 400), `unauthorized` (401: a wrong or revoked key), `forbidden` (403), `not_found`
(404), `rate_limited` (429, with `Retry-After`), `upstream_unavailable` (5xx, dropped connection, nothing listening),
`timeout` (no answer in 15 s). It only reads, so `rate_limited`, `upstream_unavailable` and `timeout` are retryable.

Page with `take` and `skip`: while `hasNextPage`, ask again with `skip: nextSkip`.

## Verifying webhooks

Cal.com signs each webhook with the secret set on it: `X-Cal-Signature-256` is the hex HMAC-SHA256 of the raw
body. `verify-webhook` computes it over `payload` exactly as given and compares in constant time, so pass the body
byte for byte as it arrived (a re-serialized JSON object will not match). A signature that does not verify answers
`{"valid": false}` and nothing from the body: the workflow decides what to answer (usually 401). When it verifies,
`event` is Cal.com's `triggerEvent` (`BOOKING_CREATED`, `BOOKING_CANCELLED`, `BOOKING_RESCHEDULED`,
`MEETING_ENDED`, ...) and `payload` the body's `payload` object. Cal.com sends no timestamp in the signature, so the
node cannot refuse a replayed webhook: deduplicate by `payload.uid` and `event` if that matters.

## The webhook registers itself

`ensure-webhook` leaves one webhook at the address, whether it runs once or a hundred times. The connection's webhookSecret signs what it sends, and goes with every update.

```json
{"name": "webhook", "node": "calcom/ensure-webhook@1", "inputs": {"url": "${env.BLOK_PUBLIC_URL}/hooks/calcom", "events": ["BOOKING_CREATED"], "webhookId": "${kept.rows.0.webhook_id}"}, "connect": {"calcom": "calcom"}}
```

Keep the `webhookId` in a table, one row for each environment, and give the id back on the next run: a new domain then moves the same
webhook, and a preview makes one of its own instead of taking production's. Any other webhook at the same url is deleted: the address
is this step's alone. The recipe `service-webhooks` has the table, the hourly check and the run at publish.

## Connection

`calcom`, provider `calcom`:

- `apiKey`: a Cal.com API key (Settings → Developer → API keys). Sent only as `Authorization: Bearer`.
- `webhookSecret`: the secret set on the Cal.com webhook.
- `apiBase` (optional): a self-hosted Cal.com's API v2, or the fake. Default `https://api.cal.com`.

```bash
blokctl connection add calcom --name calcom --field apiKey=<cal_live_...> --field webhookSecret=<secret>
```

## Shared code

The nodes share `nodes/v1/calcom/lib/client.ts` (the HTTP call, its timeout and the error mapping), a module with
`module.json` id `calcom/lib@1` that each contract lists in `"uses": {"modules": [..]}`, so `blokctl check` sees
no import leaving a node's folder and `blokctl node add` brings the module along.

## Use it

`examples/calcom-bookings.json` is ejected as `workflows/v1/calcom-bookings/calcom-bookings.json`: `POST
/calcom/bookings` for a signed-in caller lists an attendee's upcoming bookings; rate limited, every error code given a
status.

## Fake and tests

`fake/server.ts` is `GET /v2/bookings` on `kit/fake-http.ts` over five bookings (accepted, cancelled, pending, one
past), with the status, attendee, event type and time filters, `take`/`skip` and the documented `pagination` object;
a wrong key answers 401, a missing `cal-api-version` or `take` over 250 answers 400. It also exports `sign(body)`, the
signature Cal.com would send. A test scripts 403, 404, 429, 5xx, a dropped connection and a server that never answers.

Each node also carries `<name>.test.json` (the cases `blokctl test` runs in an app): a signed body that verifies and
three that do not, input refused before calling, and `apiBase` at `127.0.0.1:1` answering `upstream_unavailable`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, key and webhook secret
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "bookings",
    "node": "calcom/list-bookings@1",
    "inputs": {
      "status": [
        "upcoming"
      ],
      "attendeeEmail": "${request.body.email}",
      "sortStart": "asc",
      "take": 20
    },
    "connect": {
      "calcom": "calcom"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- First release: `calcom/list-bookings@1` (API v2, filters and pages) and `calcom/verify-webhook@1` (HMAC-SHA256, constant time).
