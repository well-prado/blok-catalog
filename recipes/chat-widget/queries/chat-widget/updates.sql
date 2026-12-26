SELECT id, role, body AS text, seq FROM chat_widget_messages
WHERE visitor = :visitor AND role = 'assistant' AND seq > :after ORDER BY seq LIMIT 100
