-- One row per message the contact form took. status: received (kept, e-mail queued) -> notified (the team's e-mail
-- went out; email_id is Resend's id). ip is the sender's address, as the route saw it, for abuse reports.
CREATE TABLE contact_messages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  subject TEXT,
  message TEXT NOT NULL,
  ip TEXT,
  status TEXT NOT NULL CHECK (status IN ('received', 'notified')),
  email_id TEXT,
  created_at TEXT NOT NULL,
  notified_at TEXT
);
CREATE INDEX contact_messages_by_date ON contact_messages (created_at);
