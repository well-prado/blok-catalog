-- 0 is WordPress's "no cover": the answer to an upload may get lost.
SELECT COALESCE(cover_id, 0) AS "coverId" FROM articles WHERE id = :id
