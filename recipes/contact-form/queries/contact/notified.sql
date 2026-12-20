UPDATE contact_messages SET status = 'notified', email_id = :emailId, notified_at = CAST(CURRENT_TIMESTAMP AS TEXT)
WHERE id = :id
