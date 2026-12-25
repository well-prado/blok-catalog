INSERT INTO gmail_triage_cursor (mailbox, history_id, updated_at) VALUES ('me', :cursor, CAST(CURRENT_TIMESTAMP AS TEXT))
ON CONFLICT (mailbox) DO UPDATE SET history_id = excluded.history_id, updated_at = excluded.updated_at
