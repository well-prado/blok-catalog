-- The visitor's last 20 messages, the oldest first and beginning with one of theirs, as some models ask.
WITH last AS (
  SELECT role, body, seq FROM chat_widget_messages WHERE visitor = :visitor ORDER BY seq DESC LIMIT 20
)
SELECT role, body AS content FROM last WHERE seq >= (SELECT MIN(seq) FROM last WHERE role = 'user') ORDER BY seq
