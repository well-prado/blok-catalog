# booking

Public booking of 30-minute slots on one Google Calendar: a page asks when the calendar is busy, the visitor books a
free slot, the app creates the calendar event (with a Google Meet link when asked) and e-mails a confirmation. No
node code: the core's `time/*`, `validate/email@1`, `id/uuid@1`, `data/map@1`, `db/*`, `render/template@1` and
`queue/enqueue@1`, the google-calendar connector and the resend connector.

| Workflow | What it does |
|---|---|
| `GET /booking/availability?from=&to=` | `{from, to, slotMinutes: 30, busy, booked}`: Google's busy times on `BLOK_PUBLIC_BOOKING_CALENDAR` (`google-calendar/freebusy@1`) and the slots this app holds or booked; every 30-minute slot that overlaps neither is free |
| `POST /bookings` | `{start, name, email, meet?}`: `start` is RFC 3339 on `:00` or `:30` (422 otherwise; 400 in the past or for a bad e-mail); 409 when Google says the slot is busy or someone else holds it; else holds it, creates the event (`google-calendar/create-event@1`, `meet: true` adds a Meet link) and answers 201 `{id, start, end, status: "confirmed", eventId, meetUrl?}` |
| `GET /bookings/:id` | One booking by its id (the visitor's receipt); 404 when there is none |
| queue `booking-confirmation` | Renders `templates/booking-confirmation.html` and sends it from `BLOK_PUBLIC_BOOKING_FROM` with `resend/send-email@1` |

How a slot is booked once:

- `bookings` has a unique index on the calendar and the slot's start in UTC (`time/add@1` writes every start as
  `...T13:00:00.000Z`, so `10:00-03:00` and `13:00Z` are the same slot). The hold is that row, written before the
  calendar is touched: of two bookings at the same moment one gets the row, the other a 409.
- The run is durable: a Google outage or 429 retries it in the background (`serve --workers`), and
  `create-event` sends an event id made from the step key, so a retry never makes a second event. A failure that will
  not pass (a token Google refuses) fails the run for good and the hold's `undo` frees the slot.
- The row is confirmed and the e-mail job queued in one `transaction`: there is never a confirmed booking without its
  e-mail queued, nor an e-mail for a booking that was not confirmed. The job id is the booking's, and Resend gets the
  step key as its idempotency key, so a retried job sends one e-mail. A Resend outage delays the e-mail, never the
  booking.

```bash
blokctl add recipe booking              # also adds the google-calendar and resend connectors
blokctl connection add google --name google --field accessToken=<OAuth token with calendar.events>
blokctl connection add resend --name resend --field apiKey=<re_...>
BLOK_PUBLIC_BOOKING_CALENDAR=agenda@example.com BLOK_PUBLIC_BOOKING_FROM='Agenda <agenda@example.com>' blokctl dev --workers
```

Things to change:

- **Slot length.** 30 minutes is in `book.json` (the `end` step's `minutes` and the `start` pattern) and in
  `availability.json` (`slotMinutes`).
- **Who may book.** The routes are public and rate limited by IP (10 bookings a minute). For signed-in customers set
  `"auth": {"mode": "required"}` on `POST /bookings` and keep `${auth.subject}` in the row.
- **The e-mail provider.** `resend/send-email@1` implements `email/send@1`, as `sendgrid/send-email@1`,
  `postmark/send-email@1`, `ses/send-email@1` and the others in `connectors/communication` do: add that connector and
  change the `send` step's `node` and `connect`.
- **The token.** The connection holds a Google OAuth access token; minting and refreshing it (a service account, or a
  user's refresh token) is the app's job, as the google-calendar connector says.
- **Times in the e-mail** are UTC; format them with `time/format@1` and the visitor's time zone if you collect it.

Why the busy check goes through a `data/map@1` step: freebusy answers `busy: []` for a free slot, and a condition
on `${busy.calendars.0.busy.0}` would read an absent value, which `!= null` does not match. Put in a list, an absent
value renders as `null`, so `${seen.busy.0} != null` says "there is a busy period".

Tested by `tests/booking.test.ts` against the google-calendar and resend fakes: a slot booked with a Meet link and
one e-mail, one without Meet, the same slot booked twice (in another time zone too), two bookings racing for one slot,
a slot Google says is busy, the availability answer, past or misaligned slots and bad e-mails, a Google outage retried
into one event and one e-mail, and the rate limit.
