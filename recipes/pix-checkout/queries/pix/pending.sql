-- The charge and its Pix: the order waits for the payer.
UPDATE pix_orders SET charge_id = :charge, status = 'pending', pix_payload = :payload, pix_image = :image,
  expires_at = :expiresAt, invoice_url = :invoiceUrl
WHERE id = :id AND status = 'creating'
