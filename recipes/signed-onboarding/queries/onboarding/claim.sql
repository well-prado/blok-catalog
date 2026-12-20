-- Claims the caller's onboarding before anything is sent: a second one for the same account breaks the primary key
-- (sql_constraint_failed, the route's 409). The date it answers goes on the contract.
INSERT INTO onboardings (id, company_name, company_document, signer_name, signer_email, status, created_at)
VALUES (:id, :companyName, :companyDocument, :signerName, :signerEmail, 'drafting', CAST(CURRENT_TIMESTAMP AS TEXT))
RETURNING substr(created_at, 1, 10) AS date
