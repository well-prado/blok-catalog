-- What the two example tools read and write. The conversations are the tables of @blok/agent.
CREATE TABLE agent_notes (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
