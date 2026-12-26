-- Once per id and role: a question sent again, or a run tried again, changes nothing.
INSERT INTO chat_widget_messages (visitor, id, role, seq, body, created_at)
SELECT :visitor, :id, :role, COALESCE(MAX(seq), 0) + 1, :body, :now FROM chat_widget_messages WHERE visitor = :visitor
ON CONFLICT (visitor, id, role) DO NOTHING
