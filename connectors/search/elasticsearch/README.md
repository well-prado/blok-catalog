# elasticsearch

Index, search and delete documents in Elasticsearch (or OpenSearch), as search/index@1, search/query@1 and search/delete@1.

| Node | What it does | Effects |
|---|---|---|
| `elasticsearch/index-documents@1` | Writes documents by id; the same id again replaces it. `{index, documents, idField?, waitVisible?}` → `{status, count}` | `elasticsearch.write` |
| `elasticsearch/query@1` | Searches documents, by words and by Elasticsearch's own query. `{index, q?, filter?, query?, sort?, limit?, cursor?}` → `{hits, total, cursor?}` | none |
| `elasticsearch/delete-documents@1` | Deletes documents by id; one that is not there is no error. `{index, ids, waitVisible?}` → `{status, count}` | `elasticsearch.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Elasticsearch's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`elasticsearch`, provider `elasticsearch`:

- `url`: The cluster's address, e.g. https://acme.es.us-east-1.aws.elastic.cloud.
- `apiKey`: An encoded API key (secret). Give it, or username and password.
- `username`: For basic authentication, which OpenSearch takes too.
- `password`: Its password (secret).

```bash
blokctl connection add elasticsearch --name elasticsearch --field url=<url>
```

Elasticsearch shows a write to searches about a second later. A step that queries what the step before wrote gives that
one `waitVisible: true`.

## Steps

```json
{ "name": "indexDocuments", "node": "elasticsearch/index-documents@1", "inputs": { "index": "articles", "documents": [ { "id": 1, "title": "Hello" } ] }, "connect": { "elasticsearch": "elasticsearch" } }
```

```json
{ "name": "query", "node": "elasticsearch/query@1", "inputs": { "index": "articles", "q": "hello", "limit": 1, "sort": [ { "id": "asc" } ] }, "connect": { "elasticsearch": "elasticsearch" } }
```

```json
{ "name": "deleteDocuments", "node": "elasticsearch/delete-documents@1", "inputs": { "index": "articles", "ids": [ "1", "2" ] }, "connect": { "elasticsearch": "elasticsearch" } }
```

## Use it

`examples/elasticsearch-query.json` is ejected as `workflows/v1/elasticsearch-query/elasticsearch-query.json`: `POST /elasticsearch/query` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://www.elastic.co/docs/api/doc/elasticsearch/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.2.0: `waitVisible` in index-documents and delete-documents.
- 0.1.0: first release.
