UPDATE onboardings SET envelope_id = :envelope, status = 'sent' WHERE id = :id AND status = 'drafting'
