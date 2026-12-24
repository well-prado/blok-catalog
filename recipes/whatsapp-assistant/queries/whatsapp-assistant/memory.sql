-- The chat's last 20 messages up to this one, as one JSON list.
SELECT '[' || COALESCE(string_agg(m.message, ',' ORDER BY m.seq), '') || ']' AS messages
FROM (
  SELECT message, seq FROM whatsapp_assistant_messages
  WHERE chat = :chat AND seq <= (SELECT seq FROM whatsapp_assistant_messages WHERE id = :id)
  ORDER BY seq DESC LIMIT 20
) m
