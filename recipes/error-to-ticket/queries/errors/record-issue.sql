-- Keeps the work item of a fingerprint; a second job that opened the same one (Plane answered it by external id)
-- changes nothing.
UPDATE error_fingerprints SET issue_id = :issue, issue_sequence = :sequence
WHERE fingerprint = :fingerprint AND issue_id IS NULL
