-- A payment this app did not create matches no row and changes nothing.
UPDATE subscription_charges SET status = :status WHERE charge_id = :charge
