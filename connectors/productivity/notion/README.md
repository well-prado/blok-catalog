# notion

Creates, finds, reads, queries and updates pages and databases, reads and adds content, comments and checks webhooks
through the Notion REST API (`Notion-Version: 2022-06-28`).

| Node | What it does | Effects |
|---|---|---|
| `notion/create-page@1` | `POST /v1/pages` in a database: `{databaseId, properties, children?}` → `{status: "created", id, url, createdTime}` | `notion.write` |
| `notion/query-database@1` | `POST /v1/databases/{id}/query`: `{databaseId, filter?, sorts?, pageSize?, startCursor?}` → `{results: [{id, url, createdTime, lastEditedTime, archived, properties}], nextCursor, hasMore}` | none |
| `notion/update-page@1` | `PATCH /v1/pages/{id}`: `{pageId, properties?, archived?}` → `{id, url, lastEditedTime, archived}` | `notion.write` |
| `notion/get-page@1` | Reads a page's title and properties. Its text comes from get-blocks. `{pageId}` → `{page}` | none |
| `notion/get-blocks@1` | Reads the content of a page or block, one level deep, as plain text and as Notion's blocks. `{blockId, pageSize?, startCursor?}` → `{text, blocks, nextCursor}` | none |
| `notion/append-blocks@1` | Adds content to the end of a page or block. `{blockId, text?, blocks?, after?}` → `{status, blockIds?}` | `notion.write` |
| `notion/create-child-page@1` | Creates a page inside another page. For a row of a database, use create-page. `{parentPageId, title, text?, blocks?, emoji?}` → `{status, id?, url?}` | `notion.write` |
| `notion/search@1` | Finds pages and databases by title, among those shared with the integration. `{query?, type?, newestFirst?, pageSize?, startCursor?}` → `{results, nextCursor}` | none |
| `notion/get-database@1` | Reads a database's title and columns. `{databaseId}` → `{id, title, url, columns}` | none |
| `notion/create-database@1` | Creates a database inside a page. `{parentPageId, title, properties}` → `{status, id?, url?}` | `notion.write` |
| `notion/add-comment@1` | Comments on a page, or answers a comment thread. `{pageId?, discussionId?, text}` → `{status, commentId?}` | `notion.write` |
| `notion/list-users@1` | Lists the workspace's people and bots. `{pageSize?, startCursor?}` → `{users, nextCursor}` | none |
| `notion/verify-webhook@1` | Checks the X-Notion-Signature of a webhook (HMAC-SHA256 of the raw body under the webhook's verification token) and answers the event, parsed. `{signature, body}` → `{type, entityId, event}` | none |
| `notion/listen@1` | Runs a workflow for each new page of a Notion database, or each change of one. The `source` of a `stream` trigger. | `stream.source` |

`properties`, `filter`, `sorts` and `children` are Notion's own JSON shapes, passed through unchanged; a page's
`properties` come back as Notion returns them.

Errors, the same on every node, are the catalog's common codes (STANDARD.md), the message in Notion's words:
`invalid_input` (400 validation, 422), `unauthorized` (401: a wrong or revoked token), `forbidden` (403), `not_found`
(404: an unknown id, or a database or page not shared with the integration), `conflict` (409), `provider_rejected`
(any other 4xx), `rate_limited` (429, with Notion's `Retry-After`), `upstream_unavailable` (no answer, a dropped
connection, a 5xx).

## Connection

`notion`, provider `notion`:

- `token`: an internal integration token. It travels only in the `Authorization` header and never appears in an error.
- `webhookToken` (optional): the `verification_token` Notion posts when a webhook is made. Needed by `verify-webhook`.
- `apiBase` (optional): default `https://api.notion.com`; the tests point it at the fake.

```bash
blokctl connection add notion --name notion --field token=<integration token>
```

## Writing twice

Notion takes no idempotency key on page creation. So `create-page` creates only when `ctx.stepStarts` is 1; a step that
has started before (a crash or timeout after it began) creates nothing and answers `{"status": "maybe_created"}`, and
`upstream_unavailable` says the page may have been created. Query the database to see whether it was. `update-page` sets
values, so running it again leaves the same page: it always acts.

## Steps

```json
{ "name": "leads", "node": "notion/query-database@1", "inputs": { "databaseId": "<database id>", "filter": { "property": "Status", "select": { "equals": "New" } }, "pageSize": 20 }, "connect": { "notion": "notion" } }
```

```json
{ "name": "lead", "node": "notion/create-page@1", "inputs": { "databaseId": "<database id>", "properties": { "Name": { "title": [{ "text": { "content": "${request.body.name}" } }] } } }, "connect": { "notion": "notion" } }
```

```json
{ "name": "close", "node": "notion/update-page@1", "inputs": { "pageId": "${lead.id}", "archived": true }, "connect": { "notion": "notion" } }
```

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

## More steps

The integration sees only the pages shared with it. `append-blocks` and `create-child-page` take `text` (a paragraph for
each line) or Notion's own `blocks`; `get-blocks` answers both.

When you make a webhook in Notion, it first posts `{ "verification_token": "secret_..." }` to the address, unsigned. Read it
in the run's log, paste it in Notion's form, and save it as `webhookToken`.

```json
{ "name": "getPage", "node": "notion/get-page@1", "inputs": { "pageId": "p1" }, "connect": { "notion": "notion" } }
```

```json
{ "name": "getBlocks", "node": "notion/get-blocks@1", "inputs": { "blockId": "p1", "pageSize": 50 }, "connect": { "notion": "notion" } }
```

```json
{ "name": "appendBlocks", "node": "notion/append-blocks@1", "inputs": { "blockId": "p1", "text": "One\n\nTwo" }, "connect": { "notion": "notion" } }
```

```json
{ "name": "createChildPage", "node": "notion/create-child-page@1", "inputs": { "parentPageId": "p0", "title": "Notes", "emoji": "📝" }, "connect": { "notion": "notion" } }
```

```json
{ "name": "search", "node": "notion/search@1", "inputs": { "query": "plan", "type": "page", "newestFirst": true }, "connect": { "notion": "notion" } }
```

```json
{ "name": "getDatabase", "node": "notion/get-database@1", "inputs": { "databaseId": "d1" }, "connect": { "notion": "notion" } }
```

```json
{ "name": "createDatabase", "node": "notion/create-database@1", "inputs": { "parentPageId": "p0", "title": "Tasks", "properties": { "Name": { "title": {} } } }, "connect": { "notion": "notion" } }
```

```json
{ "name": "addComment", "node": "notion/add-comment@1", "inputs": { "pageId": "p1", "text": "Done" }, "connect": { "notion": "notion" } }
```

```json
{ "name": "listUsers", "node": "notion/list-users@1", "inputs": { "pageSize": 10 }, "connect": { "notion": "notion" } }
```

```json
{ "name": "verifyWebhook", "node": "notion/verify-webhook@1", "inputs": { "signature": "${request.headers.x-notion-signature}", "body": "${request.rawBody}" }, "connect": { "notion": "notion" } }
```

## A workflow for each new item

Each look says when the next one is (`nextAt`), and from BLOK 3.0.0-beta.43 the app may sleep until then. An older BLOK keeps it running.
When the service says it was asked too often, the next look waits as long as it asked. A changed input starts from now again.

### `notion/listen@1`

Runs a workflow for each new page of a Notion database, or each change of one. It is the `source` of a `stream` trigger, run with `serve --workers` or `dev --workers`:

```json
{"trigger": {"stream": {"name": "notion-pages", "group": "app", "maxAttempts": 10, "source": {"node": "notion/listen@1", "inputs": {"databaseId": "db1"}, "connect": {"notion": "notion"}}}}}
```

`${request.body}` is {id, title, url, parent, properties, createdAt, updatedAt, archived}, properties as Notion gives them. The first time it starts from now, and a crash loses and repeats none. Needs BLOK 3.0.0-beta.27. Notion tells times to the minute. With `changed`, all edits of one minute are one run, after that minute ended.

## Changelog

- 0.5.0: a source says when it looks next (`nextAt`), so that an app on BLOK 3.0.0-beta.43 may sleep until then (Plane CAT-115).
- 0.4.0: `notion/listen@1`: a workflow for each new item (Plane CAT-100).
- 0.3.0: `notion/get-page@1`, `notion/get-blocks@1`, `notion/append-blocks@1`, `notion/create-child-page@1`, `notion/search@1`, `notion/get-database@1`, `notion/create-database@1`, `notion/add-comment@1`, `notion/list-users@1` and `notion/verify-webhook@1` (new connection field `webhookToken`).
- 0.2.0: catalog standard v1. Common error codes: `notion_refused` is now `invalid_input`, `forbidden`, `conflict`
  or `provider_rejected` by HTTP status; `notion_unauthorized`, `notion_not_found`, `notion_rate_limited` and
  `notion_unreachable` are `unauthorized`, `not_found`, `rate_limited` and `upstream_unavailable`. A
  `<node>.test.json` beside each contract.
- 0.1.0: first release.
