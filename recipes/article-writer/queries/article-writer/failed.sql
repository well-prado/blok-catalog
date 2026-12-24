UPDATE articles SET status = 'failed', error = :error, updated_at = :now WHERE id = :id
