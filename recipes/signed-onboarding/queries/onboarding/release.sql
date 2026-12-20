-- The undo of the claim when the send failed for good: frees the account to try again. A claim that got its
-- envelope is kept.
DELETE FROM onboardings WHERE id = :id AND envelope_id IS NULL
