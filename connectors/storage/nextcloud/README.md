# nextcloud

Upload, download, list, share and delete files on a Nextcloud server through WebDAV and the share API.

| Node | What it does | Effects |
|---|---|---|
| `nextcloud/upload-file@1` | Writes a file, over the one that was there. Repeating it writes the same bytes again. `{path, contentBase64?, text?, contentType?, createFolders?}` → `{path, bytes, etag}` | `nextcloud.write` |
| `nextcloud/download-file@1` | Reads a file of at most 5 MB. `{path}` → `{contentBase64, contentType, bytes}` | none |
| `nextcloud/list-folder@1` | Lists what a folder holds. `{path?}` → `{items}` | none |
| `nextcloud/create-folder@1` | Creates a folder; one that exists is conflict. `{path}` → `{path}` | `nextcloud.write` |
| `nextcloud/delete-file@1` | Moves a file or a folder to the trash. `{path}` → `{deleted}` | `nextcloud.write` |
| `nextcloud/share@1` | Shares a file or a folder: a public link, a user, a group or an e-mail. `{path, with?, recipient?, canEdit?, password?, expiresOn?}` → `{status, id?, url?}` | `nextcloud.share` |

Errors are the catalog's common codes (STANDARD.md), the message in Nextcloud's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. Here 409 is `not_found` (the parent folder is missing), 405 `conflict` (the folder exists) and 507 `quota_exceeded` (no space left).

## Connection

`nextcloud`, provider `nextcloud`:

- `url`: The server's address, e.g. https://cloud.example.com.
- `username`: The user's id.
- `password`: An app password of that user (secret): Settings, Security.

```bash
blokctl connection add nextcloud --name nextcloud --field url=<url> --field username=<username> --field password=<password>
```

## Writing twice

Nextcloud takes no idempotency key. So `share` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "uploadFile", "node": "nextcloud/upload-file@1", "inputs": { "path": "Reports/may 1.txt", "text": "olá", "contentType": "text/plain" }, "connect": { "nextcloud": "nextcloud" } }
```

```json
{ "name": "downloadFile", "node": "nextcloud/download-file@1", "inputs": { "path": "a.txt" }, "connect": { "nextcloud": "nextcloud" } }
```

```json
{ "name": "listFolder", "node": "nextcloud/list-folder@1", "inputs": { "path": "Reports" }, "connect": { "nextcloud": "nextcloud" } }
```

```json
{ "name": "createFolder", "node": "nextcloud/create-folder@1", "inputs": { "path": "Reports" }, "connect": { "nextcloud": "nextcloud" } }
```

```json
{ "name": "deleteFile", "node": "nextcloud/delete-file@1", "inputs": { "path": "old.txt" }, "connect": { "nextcloud": "nextcloud" } }
```

```json
{ "name": "share", "node": "nextcloud/share@1", "inputs": { "path": "Reports", "expiresOn": "2027-01-31" }, "connect": { "nextcloud": "nextcloud" } }
```

## Use it

`examples/nextcloud-list-folder.json` is ejected as `workflows/v1/nextcloud-list-folder/nextcloud-list-folder.json`: `POST /nextcloud/list-folder` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.nextcloud.com/server/latest/developer_manual/client_apis/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
