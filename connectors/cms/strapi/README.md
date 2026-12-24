# strapi

Read, create, update and delete the content of a Strapi 5 server.

| Node | What it does | Effects |
|---|---|---|
| `strapi/list-documents@1` | Lists a content type's documents, a page at a time. `{type, filters?, sort?, populate?, draft?, locale?, limit?, page?}` → `{documents, total}` | none |
| `strapi/create-document@1` | Creates a document, published unless it says draft. `{type, data, draft?, locale?}` → `{status, document?}` | `strapi.write` |
| `strapi/update-document@1` | Changes some fields of a document. `{type, documentId, data, draft?, locale?}` → `{document}` | `strapi.write` |
| `strapi/delete-document@1` | Deletes a document. `{type, documentId}` → `{deleted}` | `strapi.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Strapi's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`strapi`, provider `strapi`:

- `url`: The server's address.
- `apiToken`: An API token (secret): Settings, API Tokens.

```bash
blokctl connection add strapi --name strapi --field url=<url> --field apiToken=<apiToken>
```

## Writing twice

Strapi takes no idempotency key. So `create-document` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "listDocuments", "node": "strapi/list-documents@1", "inputs": { "type": "articles", "filters": { "title": { "$contains": "blok" } } }, "connect": { "strapi": "strapi" } }
```

```json
{ "name": "createDocument", "node": "strapi/create-document@1", "inputs": { "type": "articles", "data": { "title": "blok" }, "draft": true }, "connect": { "strapi": "strapi" } }
```

```json
{ "name": "updateDocument", "node": "strapi/update-document@1", "inputs": { "type": "articles", "documentId": "d1", "data": { "title": "new" } }, "connect": { "strapi": "strapi" } }
```

```json
{ "name": "deleteDocument", "node": "strapi/delete-document@1", "inputs": { "type": "articles", "documentId": "d1" }, "connect": { "strapi": "strapi" } }
```

## Use it

`examples/strapi-list-documents.json` is ejected as `workflows/v1/strapi-list-documents/strapi-list-documents.json`: `POST /strapi/list-documents` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.strapi.io/cms/api/rest) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
