SELECT t.id, t.name, t.slug, m.role
FROM blok_team_members m JOIN blok_teams t ON t.id = m.team_id
WHERE m.user_id = :user
ORDER BY t.created_at, t.id
