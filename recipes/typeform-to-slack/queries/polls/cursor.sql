-- Where the last run stopped; '' before the first.
SELECT COALESCE((SELECT cursor FROM poll_cursors WHERE source = :source), '') AS cursor
