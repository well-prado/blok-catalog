-- One row per order paid by Pix through Asaas. status: creating (claimed, no charge yet) -> pending (the charge and
-- its QR are there) -> paid (Asaas's webhook) -> refunded; a pending one Asaas deletes is canceled.
CREATE TABLE pix_orders (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  description TEXT NOT NULL,
  charge_id TEXT UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('creating', 'pending', 'paid', 'refunded', 'canceled')),
  pix_payload TEXT,
  pix_image TEXT,
  expires_at TEXT,
  invoice_url TEXT,
  created_at TEXT NOT NULL,
  paid_at TEXT
);

-- The Asaas customer of each buyer (the signed-in user and the CPF or CNPJ they pay with), made once.
CREATE TABLE pix_customers (
  owner_id TEXT NOT NULL,
  document TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  PRIMARY KEY (owner_id, document)
);
