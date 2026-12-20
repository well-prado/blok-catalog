SELECT fingerprint, service, type, message, count, issue_id AS "issueId", issue_sequence AS "issueSequence",
  first_seen AS "firstSeen", last_seen AS "lastSeen"
FROM error_fingerprints
ORDER BY last_seen DESC, fingerprint
LIMIT 50
