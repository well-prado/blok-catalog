-- What the person sees: what they wrote and what the agent answered, without its calls to tools.
SELECT seq, role, text FROM agent_messages
WHERE conversation_id = :id AND role IN ('user', 'assistant') AND text <> '' AND seq > :after
ORDER BY seq LIMIT 200
