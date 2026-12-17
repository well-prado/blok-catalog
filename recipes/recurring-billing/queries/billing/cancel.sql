UPDATE subscriptions SET status = 'canceled'
WHERE id = :id AND owner_id = :owner AND status = 'active'
RETURNING id, status
