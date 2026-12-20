# gcs

Puts, gets, deletes and presigns objects in one Google Cloud Storage bucket, over the JSON API with `fetch` and
`node:crypto` (no SDK). Every node implements the matching `storage/*` interface, so a workflow can swap it for
`azure-blob/*` or another storage connector without changing its inputs.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `gcs/put@1` | Media upload: `{key, body \| contentBase64, contentType?}` → `{key, size, etag, generation}` | `invalid_input`, `unauthorized`, `forbidden`, `not_found` (no bucket), `rate_limited`, `upstream_unavailable`, `timeout` | `storage.write` |
| `gcs/get@1` | `alt=media` download: `{key}` → `{key, contentBase64, contentType, size, generation}`, 5 MB at most | the same, `not_found` (no object), `gcs_too_large` | none |
| `gcs/delete@1` | `{key}` → `{key, deleted}` (`false` when there was no object) | the same as put | `storage.delete` |
| `gcs/presign@1` | A V4 signed URL: `{key, method?: GET \| PUT, expiresIn?, contentType?}` → `{url, method, expiresAt, headers?}` | `invalid_input`, `unauthorized` | none |

## Connection

`gcs`, provider `gcs`:

- `bucket`: the bucket every node reads and writes.
- `serviceAccountJson` (secret, optional): the service account's JSON key file as one string. Its `client_email` and
  `private_key` sign an RS256 JWT (scope `devstorage.read_write`) traded at the token URI for an access token, and
  presign signs V4 URLs with the key.
- `accessToken` (secret, optional): an OAuth 2.0 access token, sent as is (it expires: fine for a short job, not for a
  long-lived app). It cannot sign URLs. Give `serviceAccountJson` or `accessToken`; with both, the service account wins.
- `apiBase` (optional): default `https://storage.googleapis.com`.
- `tokenUri` (optional): where the JWT is traded; default the key file's `token_uri`, else
  `https://oauth2.googleapis.com/token`.
- `timeoutMs` (optional): default 30000.

```bash
blokctl connection add gcs --name gcs --field bucket=<bucket> --field serviceAccountJson="$(cat key.json)"
```

## Steps

```json
{ "name": "save", "node": "gcs/put@1", "inputs": { "key": "invoices/${request.body.id}.pdf", "contentBase64": "${pdf.contentBase64}", "contentType": "application/pdf" }, "connect": { "gcs": "gcs" } }
```

```json
{ "name": "file", "node": "gcs/get@1", "inputs": { "key": "invoices/42.pdf" }, "connect": { "gcs": "gcs" } }
```

```json
{ "name": "drop", "node": "gcs/delete@1", "inputs": { "key": "invoices/42.pdf" }, "connect": { "gcs": "gcs" } }
```

```json
{ "name": "link", "node": "gcs/presign@1", "inputs": { "key": "uploads/photo.png", "method": "PUT", "contentType": "image/png", "expiresIn": 900 }, "connect": { "gcs": "gcs" } }
```

## Behaviour

- **The token.** The access token a service account trades is kept in the worker's memory, per account, for at most
  30 minutes (and dropped 5 minutes before Google's expiry). Concurrent steps share one exchange. A kept token Google
  refuses with 401 is dropped and traded again once.
- **Errors.** 404 is `not_found`; 401, and a token exchange Google refuses (`invalid_grant`), are `unauthorized`, as is
  a missing or unreadable credential; 403 is `forbidden`; 429 (also at the token URI) `rate_limited`; 5xx, a refused or
  dropped connection `upstream_unavailable`; no answer within `timeoutMs` `timeout`; another 4xx `invalid_input`. The
  message is Google's `error.message`, never a token or the key.
- **Replays.** Writing the same bytes to the same name again leaves the same object (a new generation), and deleting
  a missing object answers `deleted: false`, so a replayed step needs no idempotency key. `timeout` is not retried by
  the run (a put may have landed): the workflow decides.
- **Size.** `contentBase64` and `body` carry 5 MB of data at most (STANDARD.md). An object over 5 MB answers
  `gcs_too_large` from get without being read: hand it out with presign instead.
- **Presign.** A V4 URL (`GOOG4-RSA-SHA256`, `UNSIGNED-PAYLOAD`) signed here with the service account's key; nothing
  is sent. `expiresIn` is 1 s to 7 days (V4's limit; default 1 h). A PUT with `contentType` signs it, and the uploader
  must send the `headers` answered. An `accessToken`-only connection answers `unauthorized`.

## Use it

`examples/gcs-save-file.json` is ejected as `workflows/v1/gcs-save-file/gcs-save-file.json`: `POST /files/gcs` for a
signed-in caller stores the file under `uploads/<subject>/` and answers a one-hour link.

## Fake and tests

`fake/server.ts` is the JSON API's media upload, `alt=media` download and delete, V4 signed URLs and the token
endpoint, on `kit/fake-http.ts`. It checks the JWT and signed URLs against the public key it is given. Bucket
`missing` answers 404, `locked` 403; object `slow.txt` answers after 300 ms; a test scripts 429, 5xx or a token
endpoint failure. The tests make an RSA key for the run (`generateKeyPairSync`): no private key is committed, so each
node's `<node>.test.json` holds only cases that need neither network nor a key (validation, credentials, the outage).

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and a service account JSON made for that run
```

## Changelog

- 0.1.0: put, get, delete and presign, implementing `storage/*@1`; service account JWT or access token.
