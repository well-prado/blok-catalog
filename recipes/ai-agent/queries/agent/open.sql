-- Gives the agent the word: a new conversation, or the caller's own when the agent is not at work in it. One the agent
-- left more than ten minutes ago may be taken again. No row: somebody else's, or the agent is still thinking.
INSERT INTO agent_conversations (id, owner, status, created_at, updated_at)
VALUES (:id, :owner, 'thinking', :now, :now)
ON CONFLICT (id) DO UPDATE SET status = 'thinking', error = NULL, updated_at = excluded.updated_at
WHERE agent_conversations.owner = excluded.owner
  AND (agent_conversations.status <> 'thinking' OR agent_conversations.updated_at < :stale)
RETURNING id
