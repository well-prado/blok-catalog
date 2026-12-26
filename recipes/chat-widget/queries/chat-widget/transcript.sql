-- The visitor's last 100 messages, the oldest first: what the window shows after a reload.
SELECT id, role, body AS text, seq FROM (
  SELECT id, role, body, seq FROM chat_widget_messages WHERE visitor = :visitor ORDER BY seq DESC LIMIT 100
) m ORDER BY seq
