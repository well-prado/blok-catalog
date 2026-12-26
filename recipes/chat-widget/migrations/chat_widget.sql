-- Who wrote in the chat window, without a name: the browser keeps the token, and only its hash is here.
CREATE TABLE chat_widget_visitors (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  seen_at TEXT NOT NULL
);
CREATE INDEX chat_widget_visitors_seen ON chat_widget_visitors (seen_at);

-- What both said. The browser picks a question's id, so sending it again adds nothing; its answer has the same id.
CREATE TABLE chat_widget_messages (
  visitor TEXT NOT NULL REFERENCES chat_widget_visitors (id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  seq INTEGER NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (visitor, id, role)
);
CREATE INDEX chat_widget_messages_seq ON chat_widget_messages (visitor, seq);
