-- What the model remembers: the last 10 things the person said and all that followed them, as one JSON list. It starts
-- at a person's message on purpose: a model refuses a tool's answer without the call before it.
SELECT '[' || COALESCE((
  SELECT string_agg(m.message, ',' ORDER BY m.seq)
  FROM agent_messages m
  WHERE m.conversation_id = :conversation
    AND m.seq >= (SELECT MIN(s.seq) FROM (
      SELECT seq FROM agent_messages WHERE conversation_id = :conversation AND role = 'user' ORDER BY seq DESC LIMIT 10
    ) s)
), '') || ']' AS messages,
-- and how many times it answered since the person last spoke
(SELECT COUNT(*) FROM agent_messages
 WHERE conversation_id = :conversation AND role = 'assistant'
   AND seq > (SELECT MAX(seq) FROM agent_messages WHERE conversation_id = :conversation AND role = 'user')) AS turns
