-- One row always: id is null for a token nobody has.
SELECT (SELECT id FROM chat_widget_visitors WHERE token_hash = :hash) AS id
