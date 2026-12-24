-- Once per id: a job that runs again changes nothing.
INSERT INTO telegram_assistant_messages (id, chat, seq, message, created_at)
SELECT :id, :chat, COALESCE(MAX(seq), 0) + 1, :message, :now FROM telegram_assistant_messages WHERE chat = :chat
HAVING NOT EXISTS (SELECT 1 FROM telegram_assistant_messages WHERE id = :id)
