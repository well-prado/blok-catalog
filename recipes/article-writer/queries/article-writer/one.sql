SELECT id, subject, status, title, post_id AS "postId", error FROM articles WHERE id = :id AND owner = :owner
