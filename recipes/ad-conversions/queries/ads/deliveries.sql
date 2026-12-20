SELECT provider, status, detail, updated_at AS "updatedAt" FROM ad_deliveries WHERE event_id = :eventId ORDER BY provider
