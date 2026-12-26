DELETE FROM chat_widget_messages WHERE visitor IN (SELECT id FROM chat_widget_visitors WHERE seen_at < :before)
