-- The undo of the claim when the booking failed for good: frees the slot.
DELETE FROM bookings WHERE id = :id AND status = 'holding'
