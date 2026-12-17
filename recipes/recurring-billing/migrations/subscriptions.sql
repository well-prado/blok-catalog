-- A subscription charges value_cents every month on day_of_month (1 to 28, so every month has it), Pix or boleto.
-- next_due is the YYYY-MM-DD of its next charge; the sweep claims it once it is today or before.
CREATE TABLE subscriptions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  customer TEXT NOT NULL,
  billing_type TEXT NOT NULL CHECK (billing_type IN ('PIX', 'BOLETO')),
  value_cents INTEGER NOT NULL CHECK (value_cents >= 500),
  day_of_month INTEGER NOT NULL CHECK (day_of_month BETWEEN 1 AND 28),
  next_due TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);
CREATE INDEX subscriptions_due ON subscriptions (status, next_due);

-- One row per subscription and due date: the claim, then the Asaas charge and its latest status.
CREATE TABLE subscription_charges (
  subscription_id TEXT NOT NULL,
  due_date TEXT NOT NULL,
  charge_id TEXT UNIQUE,
  status TEXT NOT NULL,
  invoice_url TEXT,
  PRIMARY KEY (subscription_id, due_date)
);
