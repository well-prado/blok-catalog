# crud-api

A JSON API over one table, each row owned by the signed-in user, with no node code: `db/query@1` and
`db/write@1` run the queries in `queries/notes/`.

| Route | What it does |
|---|---|
| `GET /notes` | The caller's notes, newest first (at most 100) |
| `GET /notes/:id` | One of the caller's notes; 404 when it is not theirs or not there (`"expect": 1`) |
| `PUT /notes/:id` | Creates or replaces the note under an id the client picks, so a retry writes the same note; 400 without a title (`sql_constraint_failed`), 404 when another user owns the id |
| `DELETE /notes/:id` | Deletes one of the caller's notes; 404 when it is not theirs or not there |

```bash
blokctl add recipe crud-api      # workflows/v1/notes/, queries/notes/, migrations/NNNN_notes.sql
blokctl dev
curl -X PUT localhost:3000/notes/n1 -H 'authorization: Bearer dev:ana' -H 'content-type: application/json' -d '{"title":"first"}'
```

To make it your own table, rename `notes` in the migration, the queries and the workflows, and change the columns.
Ownership is the `owner_id = :owner` in every query, fed by `${auth.subject}`: keep it in each new query.

Tested by `tests/crud-api.test.ts`: the recipe ejected into a fresh app and run under `blokctl dev`.
