-- Keeps what Focus NFe answered for a note still waiting (queued or processing). maybe_sent (a replayed issue that
-- could not tell whether its first start sent it) is processing: the next check reads it by its ref.
UPDATE invoices SET
  status = CASE WHEN :status = 'maybe_sent' THEN 'processing' ELSE :status END,
  provider_status = :providerStatus,
  number = :number,
  verification_code = :verificationCode,
  pdf_url = :pdfUrl,
  xml_url = :xmlUrl,
  messages = :messages,
  authorized_at = CASE WHEN :status = 'authorized' THEN CAST(CURRENT_TIMESTAMP AS TEXT) ELSE authorized_at END
WHERE id = :id AND status IN ('queued', 'processing')
