SELECT id, title, pages, chunks, status, created_at AS "createdAt"
FROM rag_documents WHERE owner_id = :owner
ORDER BY created_at DESC
LIMIT 100
