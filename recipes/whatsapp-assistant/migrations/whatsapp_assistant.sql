-- Every message of every chat, in the shape an llm/chat@1 node takes: this is the assistant's memory.
CREATE TABLE whatsapp_assistant_messages (
  id TEXT PRIMARY KEY, -- whatsapp:<Meta's message id>; its answer is the same with :answer
  chat TEXT NOT NULL,
  seq INTEGER NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (chat, seq)
);
