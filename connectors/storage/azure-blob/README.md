# azure-blob

Puts, gets, deletes and presigns blobs in one Azure Blob Storage container, over the Blob REST API with `fetch` and
`node:crypto` (no SDK). Every node implements the matching `storage/*` interface, so a workflow can swap it for
`gcs/*` or another storage connector without changing its inputs.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `azure-blob/put@1` | Put Blob (BlockBlob): `{key, body \| contentBase64, contentType?}` → `{key, size, etag}` | `invalid_input`, `unauthorized`, `forbidden`, `not_found` (no container), `rate_limited`, `upstream_unavailable`, `timeout` | `storage.write` |
| `azure-blob/get@1` | Get Blob: `{key}` → `{key, contentBase64, contentType, size, etag}`, 5 MB at most | the same, `not_found` (no blob), `azure_blob_too_large` | none |
| `azure-blob/delete@1` | Delete Blob, snapshots included: `{key}` → `{key, deleted}` (`false` when there was no blob) | the same as put | `storage.delete` |
| `azure-blob/presign@1` | A service SAS URL: `{key, method?: GET \| PUT, expiresIn?, contentType?}` → `{url, method, expiresAt, headers?}` | `invalid_input`, `unauthorized` | none |

## Connection

`azure-blob`, provider `azure-blob`:

- `accountName`: the storage account.
- `accountKey` (secret, optional): one of the account's access keys. Requests carry a Shared Key `Authorization`
  header (HMAC-SHA256 over the verb, headers, `x-ms-date`, `x-ms-version` and the resource) and presign signs a
  service SAS.
- `sasToken` (secret, optional): an account or container SAS, sent on every request instead of a key. Give
  `accountKey` or `sasToken`; with both, the key signs.
- `container`: the container every node reads and writes.
- `apiBase` (optional): default `https://<accountName>.blob.core.windows.net`; Azurite is
  `http://127.0.0.1:10000/<accountName>`.
- `timeoutMs` (optional): default 30000.

```bash
blokctl connection add azure-blob --name azure-blob --field accountName=<account> --field accountKey=<key> --field container=<container>
```

## Steps

```json
{ "name": "save", "node": "azure-blob/put@1", "inputs": { "key": "invoices/${request.body.id}.pdf", "contentBase64": "${pdf.contentBase64}", "contentType": "application/pdf" }, "connect": { "azure-blob": "azure-blob" } }
```

```json
{ "name": "file", "node": "azure-blob/get@1", "inputs": { "key": "invoices/42.pdf" }, "connect": { "azure-blob": "azure-blob" } }
```

```json
{ "name": "drop", "node": "azure-blob/delete@1", "inputs": { "key": "invoices/42.pdf" }, "connect": { "azure-blob": "azure-blob" } }
```

```json
{ "name": "link", "node": "azure-blob/presign@1", "inputs": { "key": "invoices/42.pdf", "expiresIn": 900 }, "connect": { "azure-blob": "azure-blob" } }
```

## Behaviour

- **Errors.** 404 is `not_found` (the blob, or the container on put/delete); 403 `AuthenticationFailed` (a wrong key or
  an expired SAS) and 401 are `unauthorized`; any other 403 (`AuthorizationFailure`, a SAS without the permission) is
  `forbidden`; 429 and 503 `ServerBusy` are `rate_limited`; other 5xx, a refused or dropped connection
  `upstream_unavailable`; no answer within `timeoutMs` `timeout`; another 4xx `invalid_input`. The message is Azure's
  `<Code>` and `<Message>`, never the URL (a SAS token is in it) or the key.
- **Replays.** Writing the same bytes to the same key again leaves the same blob, and deleting a missing blob answers
  `deleted: false`, so a replayed step needs no idempotency key. `timeout` is not retried by the run (a put may have
  landed): the workflow decides.
- **Size.** `contentBase64` and `body` carry 5 MB of data at most (STANDARD.md). A blob over 5 MB answers
  `azure_blob_too_large` from get without being read: hand it out with presign instead.
- **Presign.** With `accountKey`, a service SAS (`sv=2022-11-02`, `sr=b`, `sp=r` for GET, `cw` for PUT, `spr=https`
  on the real service) signed here; nothing is sent. `expiresIn` is 1 s to 7 days (default 1 h). A GET with
  `contentType` sets the download's Content-Type (`rsct`). A PUT answers `headers` the uploader must send:
  `x-ms-blob-type: BlockBlob`. With only a `sasToken`, the URL carries that token as is and `expiresAt` is its `se`.

## Use it

`examples/azure-blob-save-file.json` is ejected as `workflows/v1/azure-blob-save-file/azure-blob-save-file.json`:
`POST /files/azure` for a signed-in caller stores the file under `uploads/<subject>/` and answers a one-hour link.

## Fake and tests

`fake/server.ts` is Put/Get/Delete Blob on `kit/fake-http.ts`, checking Shared Key signatures, the connection's SAS
token and presigned service SAS URLs with its own code. Container `missing` answers 404 `ContainerNotFound`, `locked`
403 `AuthorizationFailure`; blob `slow.txt` answers after 300 ms; a test scripts 401, 429, 5xx, `ServerBusy` or a
dropped connection. Each node's `<node>.test.json` holds the cases that need no network.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, account, key and container
```

## Changelog

- 0.1.0: put, get, delete and presign, implementing `storage/*@1`; Shared Key or SAS token.
