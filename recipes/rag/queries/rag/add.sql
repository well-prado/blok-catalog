-- An RTF, or a Word file saved without its page count, has no number of pages: it is kept as 1.
INSERT INTO rag_documents (id, owner_id, title, pages, chunks, status, created_at)
VALUES (:id, :owner, :title, COALESCE(:pages, 1), :chunks, 'indexing', CAST(CURRENT_TIMESTAMP AS TEXT))
