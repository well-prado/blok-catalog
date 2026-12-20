INSERT INTO rag_documents (id, owner_id, title, pages, chunks, status, created_at)
VALUES (:id, :owner, :title, :pages, :chunks, 'indexing', CAST(CURRENT_TIMESTAMP AS TEXT))
