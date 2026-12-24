-- Every message of every chat, in the shape an llm/chat@1 node takes: this is the assistant's memory.
CREATE TABLE telegram_assistant_messages (
  id TEXT PRIMARY KEY, -- telegram:<chat>:<update>; its answer is the same with :answer
  chat TEXT NOT NULL,
  seq INTEGER NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (chat, seq)
);
