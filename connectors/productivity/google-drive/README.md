# google-drive

Lists, uploads and downloads Google Drive files through the Drive API v3, over plain `fetch` (no googleapis package).

| Node | What it does | Effects |
|---|---|---|
| `google-drive/list-files@1` | `files.list`: `{query?, pageSize?, pageToken?}` → `{files: [{id, name, mimeType, size?, modifiedTime?, parents?}], nextPageToken?}`. `query` is Drive's `q` syntax, e.g. `'<folderId>' in parents and trashed = false` | none |
| `google-drive/upload-file@1` | `files.create` with `uploadType=multipart` (metadata and bytes in one `multipart/related` request, up to 5 MB): `{name, mimeType, content, encoding?: "text" \| "base64", parentId?}` → `{status: "uploaded", fileId, name, mimeType}` | `drive.upload` |
| `google-drive/download-file@1` | `files.get` with `alt=media`: `{fileId, encoding?: "text" \| "base64"}` → `{fileId, mimeType, encoding, content, size}`. `text` decodes UTF-8; use `base64` for binary files | none |

Errors, the same on every node, each in Google's words and never with the token:

- `google_drive_unauthorized`: 401, the token expired or was revoked. Refresh it and retry.
- `google_drive_refused`: another 4xx: a query Drive cannot read, a token without a Drive scope (403), a Google Doc
  downloaded (it has no bytes: export it instead), a `mimeType` with a line break (refused before sending).
- `google_drive_not_found`: 404, no such file or folder (or not shared with the token's account).
- `google_drive_rate_limited`: 429, or a 403 whose reason is `rateLimitExceeded` / `userRateLimitExceeded`.
- `google_drive_unreachable`: no answer, a dropped connection, a 5xx. After an upload it says the file may have been
  uploaded.

## Connection

`drive`, provider `google`:

- `accessToken`: a Google OAuth 2.0 access token with a Drive scope (`drive.file` covers the files the app made or
  was given; `drive.readonly` or `drive` for the rest). Sent only as the `Authorization: Bearer` header.
- `apiBase` (optional): the fake, or a proxy. Default `https://www.googleapis.com`.

Getting and refreshing the token (a service account's signed JWT, or a user's consent and refresh token) is out of
scope for v0.1: the app does it and binds the current token. An access token lives about an hour, so an app that
holds one for longer refreshes it on `google_drive_unauthorized`.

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
