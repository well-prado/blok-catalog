# google-books

Find books by title, author or ISBN in Google Books.

| Node | What it does | Effects |
|---|---|---|
| `google-books/search-books@1` | Searches books. `{query, language?, newest?, limit?, start?}` → `{books, total}` | none |
| `google-books/get-book@1` | Reads one book, with its whole description. `{id}` → `{book}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Google Books's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`google-books`, provider `google-books`:

- `apiKey`: A Google Cloud API key with the Books API on (secret).
- `apiBase`: Optional. Default https://www.googleapis.com/books/v1; the tests point it at the fake.

```bash
blokctl connection add google-books --name google-books --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "searchBooks", "node": "google-books/search-books@1", "inputs": { "query": "isbn:9780141439587" }, "connect": { "google-books": "google-books" } }
```

```json
{ "name": "getBook", "node": "google-books/get-book@1", "inputs": { "id": "b1" }, "connect": { "google-books": "google-books" } }
```

## Use it

`examples/google-books-search-books.json` is ejected as `workflows/v1/google-books-search-books/google-books-search-books.json`: `POST /google-books/search-books` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.google.com/books/docs/v1/reference/volumes) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.1 (Plane CAT-104): a wrong key is `unauthorized`, not `invalid_input` (the service answers it with a 400).
- 0.1.0: first release.
