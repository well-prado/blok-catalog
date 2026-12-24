-- One row per conversation. status says who has the word: idle (the person), thinking (the agent), failed (the agent
-- stopped; error says why, and the person may write again).
CREATE TABLE agent_conversations (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('idle', 'thinking', 'failed')),
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Every message, in the shape an llm/chat@1 node takes and answers: this is the agent's memory.
CREATE TABLE agent_messages (
  conversation_id TEXT NOT NULL REFERENCES agent_conversations (id),
  seq INTEGER NOT NULL,
  role TEXT NOT NULL,
  text TEXT NOT NULL, -- what a person may read of it
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (conversation_id, seq)
);

-- What the two example tools read and write.
CREATE TABLE agent_notes (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
