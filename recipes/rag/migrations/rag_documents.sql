-- The PDFs each user indexed: their chunks live in the vector store (Qdrant), one point per chunk with the
-- document's id and its owner in the payload, so a question searches only its asker's documents.
CREATE TABLE rag_documents (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  pages INTEGER NOT NULL,
  chunks INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('indexing', 'ready')),
  created_at TEXT NOT NULL
);
CREATE INDEX rag_documents_owner ON rag_documents (owner_id, created_at);
