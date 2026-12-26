# google-docs

Create Google Docs, read their text, append text and fill a template's {{fields}} through the Docs API v1.

| Node | What it does | Effects |
|---|---|---|
| `google-docs/create-document@1` | Creates a document, with text if given, in the user's My Drive. `{title, text?}` → `{status, id?, url?}` | `google-docs.write` |
| `google-docs/read-document@1` | Reads a document's title and plain text, table cells separated by tabs. `{documentId}` → `{title, text, url}` | none |
| `google-docs/append-text@1` | Adds plain text at the end of a document. `{documentId, text}` → `{status}` | `google-docs.write` |
| `google-docs/fill-template@1` | Replaces {{name}} fields all over a document with their values. Repeating it finds nothing left to replace. `{documentId, values}` → `{replaced, missing}` | `google-docs.write` |
| `google-docs/replace-text@1` | Replaces texts all over a document. Repeating it finds nothing left to replace. `{documentId, replacements}` → `{replaced, counts}` | `google-docs.write` |
| `google-docs/insert-image@1` | Puts an image, by public URL, at the end of a document. `{documentId, url, widthPoints?}` → `{status}` | `google-docs.write` |

Errors are the catalog's common codes (STANDARD.md), the message in the Google Docs API's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. A 403 whose reason is a rate limit is `rate_limited`, a spent daily quota `quota_exceeded`.

## Connection

`google`, provider `google`:

- `accessToken`: A Google OAuth 2.0 access token with the documents scope (secret). BLOK renews it for a connected account.
- `apiBase`: Optional. Default https://docs.googleapis.com; the tests point it at the fake.

```bash
blokctl connection add google --name google --field accessToken=<accessToken>
```

To make a new document from a template, copy the template first in Drive (`files.copy`), then `fill-template` on the copy.

## Writing twice

the Google Docs API takes no idempotency key. So `create-document`, `append-text` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` or `{"status": "maybe_appended"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createDocument", "node": "google-docs/create-document@1", "inputs": { "title": "Contrato", "text": "Olá" }, "connect": { "google": "google" } }
```

```json
{ "name": "readDocument", "node": "google-docs/read-document@1", "inputs": { "documentId": "d1" }, "connect": { "google": "google" } }
```

```json
{ "name": "appendText", "node": "google-docs/append-text@1", "inputs": { "documentId": "d1", "text": "\nFim" }, "connect": { "google": "google" } }
```

```json
{ "name": "fillTemplate", "node": "google-docs/fill-template@1", "inputs": { "documentId": "d1", "values": { "nome": "Ada", "cpf": 1 } }, "connect": { "google": "google" } }
```

## Use it

`examples/google-docs-create-document.json` is ejected as `workflows/v1/google-docs-create-document/google-docs-create-document.json`: `POST /google-docs/create-document` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.google.com/workspace/docs/api/reference/rest) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## More steps

```json
{ "name": "replaceText", "node": "google-docs/replace-text@1", "inputs": { "documentId": "d1", "replacements": [ { "find": "2026", "replaceWith": "2027" } ] }, "connect": { "google": "google" } }
```

```json
{ "name": "insertImage", "node": "google-docs/insert-image@1", "inputs": { "documentId": "d2", "url": "https://example.com/a.png", "widthPoints": 200 }, "connect": { "google": "google" } }
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add google --name google-app --field clientId=... --field clientSecret=...
blokctl connection connect google --connector google-docs
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Turn on this API in the Google Cloud project of the client. While the project's consent
screen is in Testing, Google ends the sign-in after seven days: publish it, or keep it Internal to your Workspace.

## Changelog

- 0.2.1: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.2.0: `google-docs/replace-text@1` and `google-docs/insert-image@1`.
- 0.1.0: first release.
