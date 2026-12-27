-- Counts the occurrences (one, unless the report says it stands for more): the first makes the row, the next ones add
-- to it. Answers the count, the work item opened for
-- it so far ('' until the first job records it) and the work item's title (at most 250 characters).
INSERT INTO error_fingerprints (fingerprint, service, type, message, count, first_seen, last_seen)
VALUES (:fingerprint, :service, :type, :message, COALESCE(CAST(:times AS INTEGER), 1), CAST(CURRENT_TIMESTAMP AS TEXT), CAST(CURRENT_TIMESTAMP AS TEXT))
ON CONFLICT (fingerprint) DO UPDATE SET count = error_fingerprints.count + excluded.count, last_seen = excluded.last_seen
RETURNING count, COALESCE(issue_id, '') AS "issueId", last_seen AS "lastSeen",
  substr('[' || service || '] ' || type || ': ' || message, 1, 250) AS title
