-- One row always: body is null while there is no answer.
SELECT (SELECT body FROM chat_widget_messages WHERE visitor = :visitor AND id = :id AND role = 'assistant') AS body
