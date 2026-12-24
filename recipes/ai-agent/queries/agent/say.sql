INSERT INTO agent_messages (conversation_id, seq, role, text, message, created_at)
SELECT :conversation, COALESCE(MAX(seq), 0) + 1, :role, :text, :message, :now
FROM agent_messages WHERE conversation_id = :conversation
RETURNING seq
