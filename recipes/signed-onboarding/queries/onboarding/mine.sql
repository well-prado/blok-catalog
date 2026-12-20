SELECT id, company_name AS "companyName", company_document AS "companyDocument", signer_name AS "signerName",
  signer_email AS "signerEmail", envelope_id AS "envelopeId", status, account_status AS "accountStatus",
  created_at AS "createdAt", signed_at AS "signedAt"
FROM onboardings WHERE id = :id
