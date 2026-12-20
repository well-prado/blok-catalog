-- The undo of the claim when the checkout failed for good: frees the order id. One that got its charge is kept.
DELETE FROM pix_orders WHERE id = :id AND charge_id IS NULL
