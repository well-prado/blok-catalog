# ics/create@1

Makes a calendar file (.ics, iCalendar RFC 5545) from events: an invitation to attach to an e-mail (method REQUEST, or CANCEL to take it back) or a calendar people subscribe to (PUBLISH). Sending the same uid again with a higher sequence updates the event in the person's calendar. An event that repeats takes its rule and its time zone, which goes into the file with its clock changes. Text from outside cannot add lines of its own to the file.

- Input: `name` string, `method` string, `events` array (required)
- Output: `text` string, `contentBase64` string, `contentType` string
- Errors: `invalid_input`
- Effects: none
- Connections: none
- Add: `blokctl node add ics/create@1`

## Example step

```json
{
  "name": "invite",
  "node": "ics/create@1",
  "inputs": {
    "method": "REQUEST",
    "events": [{
      "uid": "${booking.id}@shop.example.com", "title": "Visit", "start": "${booking.start}", "end": "${booking.end}",
      "organizer": { "email": "shop@example.com", "name": "Shop" }, "attendees": [{ "email": "${booking.email}" }]
    }]
  }
}
```

Attach `${invite.contentBase64}` with `${invite.contentType}` in the mail step. To serve a calendar people subscribe to, answer
`"result": { "$http": { "rawText": "${invite.text}", "headers": { "Content-Type": "text/calendar; charset=utf-8" } } }`.

## Notes

- To change an event send the same `uid` with a higher `sequence`; to take it back, method `CANCEL` with the same `uid`.
- `REQUEST` and `CANCEL` need the `organizer`: that is who the answers go to. This node sends nothing by itself.
- The clock changes of a repeating event's zone are written until 10 years after the last event. Programs that know the zone by its
  name (all the common ones) use their own table.
- The file's time stamp is the time of the call: the same input at another time makes a file that differs in that line only.
