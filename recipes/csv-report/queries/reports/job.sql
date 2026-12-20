-- The report a job builds (the queue's payload carries only its id).
SELECT id, owner_id AS "owner" FROM reports WHERE id = :id
