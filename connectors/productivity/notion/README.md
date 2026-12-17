# notion

Creates, queries and updates pages in Notion databases through the Notion REST API (`Notion-Version: 2022-06-28`).

| Node | What it does | Effects |
|---|---|---|
| `notion/create-page@1` | `POST /v1/pages` in a database: `{databaseId, properties, children?}` → `{status: "created", id, url, createdTime}` | `notion.write` |
| `notion/query-database@1` | `POST /v1/databases/{id}/query`: `{databaseId, filter?, sorts?, pageSize?, startCursor?}` → `{results: [{id, url, createdTime, lastEditedTime, archived, properties}], nextCursor, hasMore}` | none |
| `notion/update-page@1` | `PATCH /v1/pages/{id}`: `{pageId, properties?, archived?}` → `{id, url, lastEditedTime, archived}` | `notion.write` |

`properties`, `filter`, `sorts` and `children` are Notion's own JSON shapes, passed through unchanged; a page's
`properties` come back as Notion returns them.

Errors, the same on every node: `notion_unauthorized` (401: a wrong or revoked token), `notion_not_found` (404: an
unknown id, or a database or page not shared with the integration), `notion_refused` (400 validation, 403, 409
conflict), `notion_rate_limited` (429, with Notion's `Retry-After`), `notion_unreachable` (no answer, a dropped
connection, a 5xx).

## Connection

`notion`, provider `notion`:

- `token`: an internal integration token. It travels only in the `Authorization` header and never appears in an error.
- `apiBase` (optional): default `https://api.notion.com`; the tests point it at the fake.

```bash
blokctl connection add notion --name notion --field token=<integration token>
```

## Writing twice

Notion takes no idempotency key on page creation. So `create-page` creates only when `ctx.stepStarts` is 1; a step that
has started before (a crash or timeout after it began) creates nothing and answers `{"status": "maybe_created"}`, and
`notion_unreachable` says the page may have been created. Query the database to see whether it was. `update-page` sets
values, so running it again leaves the same page: it always acts.

## Use it

`examples/notion-lead.json` is ejected as `workflows/v1/notion-lead/notion-lead.json`: `POST /notion/leads` for a
signed-in caller, rate limited, every error code given a status. Set `databaseId` to yours. It passes `blokctl check`.

## Fake and tests

`fake/server.ts` is the three endpoints on `kit/fake-http.ts`, with one database (`Name`, `Status`, `Score`): a wrong
token answers 401 `unauthorized`, a missing `Notion-Version` 400 `missing_version`, an unknown property 400
`validation_error`, an unknown database or page 404 `object_not_found`, an archived page 400, a bad cursor 400;
`fake.limit(s)` answers the next request 429 with `Retry-After: s`; a test scripts 409, 5xx or a dropped connection.
The fake forwards `filter` and `sorts` without evaluating them.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, token and database id
```
