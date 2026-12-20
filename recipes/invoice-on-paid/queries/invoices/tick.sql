-- One more check of a note: answers how many there were, and where it stands.
UPDATE invoices SET checks = checks + 1 WHERE id = :id
RETURNING checks, status
