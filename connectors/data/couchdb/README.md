# couchdb

Documents in Apache CouchDB (or Cloudant): read, save, find with Mango, delete, and follow the changes.

| Node | What it does | Effects |
|---|---|---|
| `couchdb/get-document@1` | Reads a document. `{database, id}` → `{document, rev}` | none |
| `couchdb/save-document@1` | Creates a document, or changes the one whose rev you give; any other is conflict. A repeated step finds what it wrote. `{database, id, document, rev?, overwrite?}` → `{rev}` | `couchdb.write` |
| `couchdb/find-documents@1` | Finds documents with a Mango selector. `{database, selector, fields?, sort?, limit?, cursor?}` → `{documents, cursor}` | none |
| `couchdb/delete-document@1` | Deletes a document; one that is not there is no error. `{database, id, rev?}` → `{deleted}` | `couchdb.write` |
| `couchdb/list-changes@1` | Lists what changed in a database since a point; keep `since` for the next time. `{database, since?, limit?, withDocuments?}` → `{changes, since, pending}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in CouchDB's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`couchdb`, provider `couchdb`:

- `url`: The server's address, e.g. http://couchdb:5984.
- `username`: 
- `password`: (secret)

```bash
blokctl connection add couchdb --name couchdb --field url=<url> --field username=<username> --field password=<password>
```

CouchDB changes a document only for who knows its current `rev`: read it, or let `overwrite` do so. A changed document someone wrote in between is
`conflict`. `find-documents` needs an index to be fast: create it once with `POST /<database>/_index`.

## Steps

```json
{ "name": "getDocument", "node": "couchdb/get-document@1", "inputs": { "database": "loja", "id": "pedido:1" }, "connect": { "couchdb": "couchdb" } }
```

```json
{ "name": "saveDocument", "node": "couchdb/save-document@1", "inputs": { "database": "loja", "id": "pedido:1", "document": { "total": 3 }, "rev": "1-a" }, "connect": { "couchdb": "couchdb" } }
```

```json
{ "name": "findDocuments", "node": "couchdb/find-documents@1", "inputs": { "database": "loja", "selector": { "total": { "$gt": 1 } }, "limit": 1 }, "connect": { "couchdb": "couchdb" } }
```

```json
{ "name": "deleteDocument", "node": "couchdb/delete-document@1", "inputs": { "database": "loja", "id": "pedido:1", "rev": "1-a" }, "connect": { "couchdb": "couchdb" } }
```

```json
{ "name": "listChanges", "node": "couchdb/list-changes@1", "inputs": { "database": "loja", "since": "1-x", "withDocuments": true }, "connect": { "couchdb": "couchdb" } }
```

## Use it

`examples/couchdb-get-document.json` is ejected as `workflows/v1/couchdb-get-document/couchdb-get-document.json`: `POST /couchdb/get-document` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.couchdb.org/en/stable/api/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
