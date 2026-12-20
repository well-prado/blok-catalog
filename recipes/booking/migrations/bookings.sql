-- One row per booked slot. start_at is the slot's start in UTC (2026-12-21T13:00:00.000Z), so the same instant
-- written in another time zone is the same key: the unique index is what stops two bookings of one slot.
-- status: holding (claimed, the calendar event not made yet) -> confirmed.
CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  calendar_id TEXT NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('holding', 'confirmed')),
  event_id TEXT,
  event_link TEXT,
  meet_url TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX bookings_slot ON bookings (calendar_id, start_at);
