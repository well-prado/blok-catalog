# dropbox

Upload, download, list, delete and share Dropbox files through the Dropbox API v2.

| Node | What it does | Effects |
|---|---|---|
| `dropbox/upload-file@1` | Uploads a file of up to 5 MB. Overwriting (the default) makes a repeated upload write the same file again. `{path, contentBase64, mode?}` → `{id, path, size, rev}` | `dropbox.write` |
| `dropbox/download-file@1` | Downloads a file of up to 5 MB. `{path}` → `{name, size, contentBase64}` | none |
| `dropbox/list-folder@1` | Lists a folder's files and folders, a page at a time. `{path?, recursive?, limit?, cursor?}` → `{entries, cursor, more}` | none |
| `dropbox/delete-file@1` | Moves a file or a folder to Dropbox's trash. `{path}` → `{path}` | `dropbox.write` |
| `dropbox/share-link@1` | Makes a public link to a file or a folder, or answers the one it already has. `{path}` → `{url}` | `dropbox.share` |
| `dropbox/list-changes@1` | Lists what changed in a folder since a cursor, for a workflow that runs on a schedule or by a webhook. The first run answers nothing and the cursor to keep. `{cursor?, path?}` → `{changes, cursor}` | none |
| `dropbox/confirm-webhook@1` | Answers the request Dropbox makes to a webhook's address before it uses it, with the challenge it sent. `{challenge}` → `{$http}` | none |
| `dropbox/verify-webhook@1` | Checks the X-Dropbox-Signature of a webhook and answers whose files changed. `{signature, body}` → `{accounts}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Dropbox's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. Dropbox answers an endpoint's own refusal with 409: a missing path is `not_found`, a full account `quota_exceeded`, the rest `conflict`.

## Connection

`dropbox`, provider `dropbox`:

- `accessToken`: An OAuth 2.0 access token with files.content.write, files.content.read and sharing.write (secret). BLOK renews it for a connected account.
- `apiBase`: Optional. Default https://api.dropboxapi.com, and https://content.dropboxapi.com for a file's bytes; the tests point it at the fake.

```bash
blokctl connection add dropbox --name dropbox --field accessToken=<accessToken>
```

## Steps

```json
{ "name": "uploadFile", "node": "dropbox/upload-file@1", "inputs": { "path": "/docs/ação.txt", "contentBase64": "aGVsbG8=" }, "connect": { "dropbox": "dropbox" } }
```

```json
{ "name": "downloadFile", "node": "dropbox/download-file@1", "inputs": { "path": "/docs/a.txt" }, "connect": { "dropbox": "dropbox" } }
```

```json
{ "name": "listFolder", "node": "dropbox/list-folder@1", "inputs": { "path": "/docs" }, "connect": { "dropbox": "dropbox" } }
```

```json
{ "name": "deleteFile", "node": "dropbox/delete-file@1", "inputs": { "path": "/docs/a.txt" }, "connect": { "dropbox": "dropbox" } }
```

```json
{ "name": "shareLink", "node": "dropbox/share-link@1", "inputs": { "path": "/docs/a.txt" }, "connect": { "dropbox": "dropbox" } }
```

## Use it

`examples/dropbox-upload-file.json` is ejected as `workflows/v1/dropbox-upload-file/dropbox-upload-file.json`: `POST /dropbox/upload-file` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://www.dropbox.com/developers/documentation/http/documentation) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## More steps

A webhook needs two routes at one address: `GET` runs `confirm-webhook` with `{"challenge": "${request.query.challenge}"}` and answers its
output, and `POST` runs `verify-webhook`. Dropbox says only whose files changed: `list-changes` says which.

Connection fields added in this version:

- `appSecret`: Optional. The app's secret (secret), for verify-webhook.

```json
{ "name": "listChanges", "node": "dropbox/list-changes@1", "inputs": { "cursor": "A" }, "connect": { "dropbox": "dropbox" } }
```

```json
{ "name": "confirmWebhook", "node": "dropbox/confirm-webhook@1", "inputs": { "challenge": "${request.query.challenge}" }, "connect": { "dropbox": "dropbox" } }
```

```json
{ "name": "verifyWebhook", "node": "dropbox/verify-webhook@1", "inputs": { "signature": "${request.headers.x-dropbox-signature}", "body": "${request.rawBody}" }, "connect": { "dropbox": "dropbox" } }
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add dropbox --name dropbox-app --field clientId=... --field clientSecret=...
blokctl connection connect dropbox --connector dropbox
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Tick the same permissions in the app's Permissions tab.

## Changelog

- 0.2.1 (Plane CAT-104): a token without the permission a Node needs is `forbidden`, not `unauthorized`.
  `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.2.0: `dropbox/list-changes@1`, `dropbox/confirm-webhook@1` and `dropbox/verify-webhook@1`.
- 0.1.0: first release.
