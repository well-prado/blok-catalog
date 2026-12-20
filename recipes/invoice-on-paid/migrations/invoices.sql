-- One NFS-e per confirmed payment (id = the payment's id, also the note's ref at Focus NFe, so it is issued once).
-- status: queued -> processing (Focus queued it at the city hall) -> authorized | rejected; gave_up when the city hall
-- took longer than the checks allow (the note may still come: read it with focusnfe/get@1); cancelling | cancelled
-- when it was cancelled at Focus. checks counts the polls; emailed_at is set once the customer got the e-mail.
CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  description TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_document TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'processing', 'authorized', 'rejected', 'gave_up', 'cancelling', 'cancelled')),
  provider_status TEXT,
  number TEXT,
  verification_code TEXT,
  pdf_url TEXT,
  xml_url TEXT,
  messages TEXT,
  checks INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  authorized_at TEXT,
  emailed_at TEXT
);
