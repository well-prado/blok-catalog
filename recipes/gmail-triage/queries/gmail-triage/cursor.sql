-- '' before the first look.
SELECT COALESCE((SELECT history_id FROM gmail_triage_cursor WHERE mailbox = 'me'), '') AS cursor
