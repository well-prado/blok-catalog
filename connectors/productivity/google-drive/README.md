# google-drive

Lists, reads, uploads, downloads, copies, moves, shares and trashes Google Drive files and folders through the Drive API v3, over plain `fetch` (no googleapis package).

| Node | What it does | Effects |
|---|---|---|
| `google-drive/list-files@1` | `files.list`: `{query?, pageSize?, pageToken?}` → `{files: [{id, name, mimeType, size?, modifiedTime?, parents?}], nextPageToken?}`. `query` is Drive's `q` syntax, e.g. `'<folderId>' in parents and trashed = false` | none |
| `google-drive/upload-file@1` | `files.create` with `uploadType=multipart` (metadata and bytes in one `multipart/related` request, up to 5 MB): `{name, mimeType, content, encoding?: "text" \| "base64", parentId?}` → `{status: "uploaded", fileId, name, mimeType}` | `drive.upload` |
| `google-drive/download-file@1` | `files.get` with `alt=media`: `{fileId, encoding?: "text" \| "base64"}` → `{fileId, mimeType, encoding, content, size}`. `text` decodes UTF-8; use `base64` for binary files | none |
| `google-drive/get-file@1` | Reads a file's or folder's name, type, size, folder and link. `{fileId}` → `{file}` | none |
| `google-drive/create-folder@1` | Creates a folder. With reuse, one of that name already in the same place is answered instead. `{name, parentId?, reuse?}` → `{status, folderId?, url?}` | `google-drive.write` |
| `google-drive/copy-file@1` | Copies a file, for example a Docs template, with a new name and folder. `{fileId, name?, parentId?}` → `{status, file?}` | `google-drive.write` |
| `google-drive/update-file@1` | Renames a file or folder, moves it to another folder, or changes its description. `{fileId, name?, folderId?, description?}` → `{file}` | `google-drive.write` |
| `google-drive/trash-file@1` | Moves a file or folder to the trash, or back. Drive empties the trash after 30 days. `{fileId, restore?}` → `{trashed}` | `google-drive.write` |
| `google-drive/share-file@1` | Shares a file or folder with a person, a group, a company or anyone with the link. `{fileId, role, with, email?, domain?, notify?, message?}` → `{permissionId, url}` | `google-drive.write` |
| `google-drive/list-changes@1` | Lists the files added or changed since a point in time, for a workflow that runs on a schedule. `{cursor?, folderId?}` → `{files, removedIds, cursor}` | none |
| `google-drive/listen@1` | Runs a workflow for each new file in Google Drive, or each change of one. The `source` of a `stream` trigger. | `stream.source` |

Errors, the same on every node, each in Google's words and never with the token:

The errors are the catalog's common codes (STANDARD.md), the message in Google's words:

- `invalid_input`: 400 or 422: a query Drive cannot read; a `mimeType` with a line break (refused before sending).
- `unauthorized`: 401, the token expired or was revoked. Refresh it and retry.
- `forbidden`: a 403 such as a token without a Drive scope.
- `not_found`: 404, no such file or folder (or not shared with the token's account).
- `conflict`: 409 or 412.
- `provider_rejected`: Drive's own rule (403 `fileNotDownloadable`: a Google Doc has no bytes, export it instead), or
  any other 4xx.
- `quota_exceeded` (upload-file): 403 `storageQuotaExceeded`, the account's Drive is full.
- `rate_limited`: 429, or a 403 whose reason is `rateLimitExceeded` / `userRateLimitExceeded`.
- `upstream_unavailable`: no answer, a dropped connection, a 5xx. After an upload it says the file may have been
  uploaded.

## Connection

`drive`, provider `google`:

- `accessToken`: a Google OAuth 2.0 access token with a Drive scope (`drive.file` covers the files the app made or
  was given; `drive.readonly` or `drive` for the rest). Sent only as the `Authorization: Bearer` header.
- `apiBase` (optional): the fake, or a proxy. Default `https://www.googleapis.com`.

BLOK gets and renews the token of a connected account ([Signing in](#signing-in)), of a person or, with `--grant
jwt_bearer`, of a service account. Bound by hand, a token lives about an hour.

```bash
blokctl connection add google --name google --field accessToken=<access token>
```

## Uploading twice

Drive takes no idempotency key. So `upload-file` uploads only when `ctx.stepStarts` is 1. A step that has started
before (a crash or a timeout after it began) uploads nothing and answers `{"status": "maybe_uploaded", "name"}`: the
workflow can look for the file with `list-files` (`name = '<name>' and '<folderId>' in parents`) and upload again.

## Limits

Multipart upload takes files up to 5 MB; bigger ones need Drive's resumable upload, which v0.1 does not do.
`download-file` holds the whole file in memory: fine for documents, not for large media.

## Steps

```json
{ "name": "reports", "node": "google-drive/list-files@1", "inputs": { "query": "name contains 'report' and trashed = false", "pageSize": 20 }, "connect": { "drive": "drive" } }
```

```json
{ "name": "upload", "node": "google-drive/upload-file@1", "inputs": { "name": "report.csv", "mimeType": "text/csv", "content": "${csv.text}", "parentId": "<folder id>" }, "connect": { "drive": "drive" } }
```

```json
{ "name": "file", "node": "google-drive/download-file@1", "inputs": { "fileId": "${request.params.id}", "encoding": "base64" }, "connect": { "drive": "drive" } }
```

## Use it

`examples/drive-upload.json` is ejected as `workflows/v1/drive-upload/drive-upload.json`: `POST /drive/files` for a
signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is `files.list`, multipart `files.create` and `files.get` (`alt=media`) on `kit/fake-http.ts`, over a
folder, a text file, a PNG and a Google Doc: a wrong token answers 401, `NO_SCOPE_TOKEN` 403, an unknown file or
folder 404, a Google Doc download 403 `fileNotDownloadable`, a `q` it cannot read 400; a test scripts 429, a 403
rate limit, 5xx or a dropped connection. Its `q` knows `name contains`, `name =`, `in parents`, `mimeType =`/`!=`
and `trashed = false`, joined by `and`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token, to bind as apiBase and accessToken
```

## More steps

Files in shared drives work too. `list-changes` is how a cron workflow watches a Drive or one folder: the first run, with no
`cursor`, answers no file and the position to keep.

```json
{ "name": "getFile", "node": "google-drive/get-file@1", "inputs": { "fileId": "f1" }, "connect": { "drive": "drive" } }
```

```json
{ "name": "createFolder", "node": "google-drive/create-folder@1", "inputs": { "name": "Ana's", "parentId": "p1" }, "connect": { "drive": "drive" } }
```

```json
{ "name": "copyFile", "node": "google-drive/copy-file@1", "inputs": { "fileId": "f0", "name": "a.pdf", "parentId": "p1" }, "connect": { "drive": "drive" } }
```

```json
{ "name": "updateFile", "node": "google-drive/update-file@1", "inputs": { "fileId": "f1", "name": "b.pdf", "folderId": "p2" }, "connect": { "drive": "drive" } }
```

```json
{ "name": "trashFile", "node": "google-drive/trash-file@1", "inputs": { "fileId": "f2" }, "connect": { "drive": "drive" } }
```

```json
{ "name": "shareFile", "node": "google-drive/share-file@1", "inputs": { "fileId": "f1", "role": "writer", "with": "user", "email": "ana@example.com" }, "connect": { "drive": "drive" } }
```

```json
{ "name": "listChanges", "node": "google-drive/list-changes@1", "inputs": { "cursor": "5" }, "connect": { "drive": "drive" } }
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add google --name google-app --field clientId=... --field clientSecret=...
blokctl connection connect drive --connector google-drive
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Turn on this API in the Google Cloud project of the client. While the project's consent
screen is in Testing, Google ends the sign-in after seven days: publish it, or keep it Internal to your Workspace.
`upload-file` and `create-folder` ask only for `drive.file`, which sees the files the app made or the person opened
with it. To write into any folder, change the scope to `https://www.googleapis.com/auth/drive` in blok.json.

## A workflow for each new item

Each look says when the next one is (`nextAt`), and from BLOK 3.0.0-beta.43 the app may sleep until then. An older BLOK keeps it running.
When the service says it was asked too often, the next look waits as long as it asked. A changed input starts from now again.

### `google-drive/listen@1`

Runs a workflow for each new file in Google Drive, or each change of one. It is the `source` of a `stream` trigger, run with `serve --workers` or `dev --workers`:

```json
{"trigger": {"stream": {"name": "drive-files", "group": "app", "maxAttempts": 10, "source": {"node": "google-drive/listen@1", "inputs": {}, "connect": {"drive": "drive"}}}}}
```

`${request.body}` is {id, name, mimeType, size, modifiedTime, parents, url, trashed, createdTime}. Folders, deleted and trashed files are left out. The first time it starts from now, and a crash loses and repeats none. Needs BLOK 3.0.0-beta.27. New means its creation date: a file shared with you or moved into the folder was made before, and an uploader may set an old date. Use `"on": "changed"` for those.

## Changelog

- 0.5.0: a source says when it looks next (`nextAt`), so that an app on BLOK 3.0.0-beta.43 may sleep until then (Plane CAT-115).
- 0.4.0: `google-drive/listen@1`: a workflow for each new item (Plane CAT-100).
- 0.3.1: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.3.0: `google-drive/get-file@1`, `google-drive/create-folder@1`, `google-drive/copy-file@1`, `google-drive/update-file@1`, `google-drive/trash-file@1`, `google-drive/share-file@1` and `google-drive/list-changes@1`.
- 0.2.0: catalog standard v1. Common error codes: `google_drive_refused` is now `invalid_input`, `forbidden`,
  `conflict` or `provider_rejected` (a Google Doc to download) by HTTP status and Drive's reason;
  `google_drive_unauthorized`, `google_drive_not_found`, `google_drive_rate_limited` and `google_drive_unreachable`
  are `unauthorized`, `not_found`, `rate_limited` and `upstream_unavailable`. `upload-file` answers a full Drive with
  `quota_exceeded`. A `<node>.test.json` beside each contract.
- 0.1.0: first release.
