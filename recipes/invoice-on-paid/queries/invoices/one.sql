SELECT id, amount_cents AS "amountCents", description, customer_name AS "customerName",
  customer_document AS "customerDocument", customer_email AS "customerEmail", status, provider_status AS "providerStatus",
  number, verification_code AS "verificationCode", pdf_url AS "pdfUrl", xml_url AS "xmlUrl", messages, checks,
  created_at AS "createdAt", authorized_at AS "authorizedAt", emailed_at AS "emailedAt"
FROM invoices WHERE id = :id
