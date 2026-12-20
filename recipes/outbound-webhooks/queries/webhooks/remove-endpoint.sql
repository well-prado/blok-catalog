-- Stops new deliveries to the endpoint (one already pending still runs its attempts); its history stays.
UPDATE webhook_endpoints SET active = 0 WHERE id = :id AND owner_id = :owner AND active = 1
