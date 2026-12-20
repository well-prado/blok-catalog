-- One onboarding per account (id = the signed-in subject): the company, who signs for it, the Clicksign envelope
-- and where it stands. status: drafting (claimed, envelope not sent yet) -> sent -> signed | declined | expired |
-- canceled. account_status turns active when the contract is signed.
CREATE TABLE onboardings (
  id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL,
  company_document TEXT NOT NULL,
  signer_name TEXT NOT NULL,
  signer_email TEXT NOT NULL,
  envelope_id TEXT UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('drafting', 'sent', 'signed', 'declined', 'expired', 'canceled')),
  account_status TEXT NOT NULL DEFAULT 'pending' CHECK (account_status IN ('pending', 'active')),
  created_at TEXT NOT NULL,
  signed_at TEXT
);
