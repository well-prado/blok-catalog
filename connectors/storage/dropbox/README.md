# dropbox

Upload, download, list, delete and share Dropbox files through the Dropbox API v2.

| Node | What it does | Effects |
|---|---|---|
| `dropbox/upload-file@1` | Uploads a file of up to 5 MB. Overwriting (the default) makes a repeated upload write the same file again. `{path, contentBase64, mode?}` → `{id, path, size, rev}` | `dropbox.write` |
| `dropbox/download-file@1` | Downloads a file of up to 5 MB. `{path}` → `{name, size, contentBase64}` | none |
| `dropbox/list-folder@1` | Lists a folder's files and folders, a page at a time. `{path?, recursive?, limit?, cursor?}` → `{entries, cursor, more}` | none |
| `dropbox/delete-file@1` | Moves a file or a folder to Dropbox's trash. `{path}` → `{path}` | `dropbox.write` |
| `dropbox/share-link@1` | Makes a public link to a file or a folder, or answers the one it already has. `{path}` → `{url}` | `dropbox.share` |

Errors are the catalog's common codes (STANDARD.md), the message in Dropbox's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. Dropbox answers an endpoint's own refusal with 409: a missing path is `not_found`, a full account `quota_exceeded`, the rest `conflict`.

## Connection

`dropbox`, provider `dropbox`:

- `accessToken`: An OAuth 2.0 access token with files.content.write, files.content.read and sharing.write (secret). It lasts four hours: the app refreshes it.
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

## Changelog

- 0.1.0: first release.
