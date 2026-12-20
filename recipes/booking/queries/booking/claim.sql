-- Holds the slot before the calendar is touched: a second booking of it breaks bookings_slot
-- (sql_constraint_failed, the route's 409).
INSERT INTO bookings (id, calendar_id, start_at, end_at, name, email, status, created_at)
VALUES (:id, :calendar, :start, :end, :name, :email, 'holding', CAST(CURRENT_TIMESTAMP AS TEXT))
