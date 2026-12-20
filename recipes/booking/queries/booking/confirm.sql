UPDATE bookings SET status = 'confirmed', event_id = :event, event_link = :link, meet_url = :meet
WHERE id = :id AND status = 'holding'
