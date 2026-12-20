SELECT id, start_at AS "start", end_at AS "end", name, email, status, event_id AS "eventId", event_link AS "eventLink",
  meet_url AS "meetUrl"
FROM bookings WHERE id = :id
