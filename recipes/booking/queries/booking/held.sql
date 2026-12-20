-- The slots this app booked between two instants (UTC text compares in order).
SELECT start_at AS "start", end_at AS "end", status FROM bookings
WHERE calendar_id = :calendar AND start_at < :to AND end_at > :from
ORDER BY start_at
