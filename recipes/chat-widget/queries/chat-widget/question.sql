-- What a visitor asked, and the answer when there is one already: for an agent that answers later.
SELECT (SELECT body FROM chat_widget_messages WHERE visitor = :visitor AND id = :id AND role = 'user') AS text,
  (SELECT body FROM chat_widget_messages WHERE visitor = :visitor AND id = :id AND role = 'assistant') AS answer
