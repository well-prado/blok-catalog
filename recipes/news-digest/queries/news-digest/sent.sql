UPDATE digest_items SET sent_at = :now WHERE sent_at IS NULL AND added_at <= :now
