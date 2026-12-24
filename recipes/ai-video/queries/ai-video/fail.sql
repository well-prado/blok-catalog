-- A run that ended well with no video in it is a failure too.
UPDATE ai_videos SET status = 'failed', error = COALESCE(:error, 'no_video') WHERE hook = :hook AND status = 'making'
