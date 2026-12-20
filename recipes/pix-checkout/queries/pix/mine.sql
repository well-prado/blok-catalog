SELECT id AS "orderId", status, amount_cents AS "amountCents", description, charge_id AS "chargeId",
  pix_payload AS "copiaECola", pix_image AS "qrCodePng", expires_at AS "expiresAt", invoice_url AS "invoiceUrl",
  created_at AS "createdAt", paid_at AS "paidAt"
FROM pix_orders WHERE id = :id AND owner_id = :owner
