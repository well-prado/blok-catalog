-- The newest 80 that no digest covered.
SELECT title, COALESCE(link, '') AS link, summary, feed FROM digest_items
WHERE sent_at IS NULL AND added_at <= :now ORDER BY added_at DESC, id LIMIT 80
