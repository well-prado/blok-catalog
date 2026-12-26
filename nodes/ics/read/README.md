# ics/read@1

Reads a calendar file (.ics, iCalendar RFC 5545: an invitation, an export or the calendar at an address) into its events, with every time in UTC, whatever time zone the file uses, including the ones only the file describes (Outlook's). A whole-day event keeps its days (2026-12-25, the end being the day after). An event that repeats comes once, with its rule in recurrence and the times left out in excluded; it is not expanded.

- Input: `text` string, `contentBase64` string, `timezone` string
- Output: `name` string or null, `method` string or null, `events` array
- Errors: `invalid_input`, `too_large`
- Effects: none
- Connections: none
- Add: `blokctl node add ics/read@1`

## Example step

```json
{ "name": "calendar", "node": "ics/read@1", "inputs": { "contentBase64": "${mail.attachments.0.contentBase64}", "timezone": "America/Sao_Paulo" } }
```

To follow a calendar by its address, read it with `http/request@1` and pass the body as `text`.

## Notes

- Save an event by its `uid` and keep the highest `sequence`: a changed invitation comes again with the same `uid`. A changed
  occurrence of an event that repeats has the `uid` of the event and its own `recurrenceId`.
- `recurrence` is the rule, not the dates: a rule with no end has no last date.
- An hour that clocks skip is read with the offset before the change, as RFC 5545 says.
- Limits, `too_large`: 5 MB, 5,000 events, 10,000 left-out times, 300 rules in one time zone. Attendees over 1,000 are cut.
- Tasks (`VTODO`), journals and free/busy blocks are ignored.
