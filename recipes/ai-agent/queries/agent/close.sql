-- Gives the word back to the person.
UPDATE agent_conversations SET status = :status, error = :error, updated_at = :now
WHERE id = :conversation AND status = 'thinking'
RETURNING id
