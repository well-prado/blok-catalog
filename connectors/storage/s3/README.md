# s3

Puts, gets, lists, copies, deletes and presigns objects in any S3-compatible store (AWS S3, Cloudflare R2, MinIO) with Bun's
built-in `S3Client` (`import { S3Client } from "bun"`): no npm package.

| Node | What it does | Implements | Effects |
|---|---|---|---|
| `s3/put-object@1` | `{key, text \| body \| base64 \| contentBase64, contentType?}` → `{key, size}` | `storage/put@1` | `s3.write` |
| `s3/get-object@1` | `{key, as?: "text" \| "base64"}` → `{key, size, contentBase64, text \| base64}` | `storage/get@1` | none |
| `s3/delete-object@1` | `{key}` → `{key, deleted: true}`; a missing key succeeds too | `storage/delete@1` | `s3.delete` |
| `s3/presign@1` | `{key, method?: "GET" \| "PUT", expiresIn?, contentType?}` → `{url, method, expiresAt}`, signed locally | `storage/presign@1` | none |
| `s3/list-objects@1` | `{prefix?, after?, limit?}` → `{objects: [{key, size, modifiedAt, etag}], next}` | | none |
| `s3/stat-object@1` | `{key}` → `{exists, size, contentType, modifiedAt, etag}`; a missing key is `exists: false` | | none |
| `s3/copy-object@1` | `{from, to, move?}` → `{key, size}`, inside the bucket | | `s3.write` |

```json
{
  "name": "save",
  "node": "s3/put-object@1",
  "inputs": { "key": "${auth.subject}", "text": "${request.body.text}", "contentType": "text/plain;charset=utf-8" },
  "connect": { "s3": "s3" }
}
```

```json
{
  "name": "file",
  "node": "s3/get-object@1",
  "inputs": { "key": "invoices/${request.params.id}.pdf", "as": "base64" },
  "connect": { "s3": "s3" }
}
```

```json
{
  "name": "removed",
  "node": "s3/delete-object@1",
  "inputs": { "key": "${auth.subject}" },
  "connect": { "s3": "s3" }
}
```

```json
{
  "name": "upload",
  "node": "s3/presign@1",
  "inputs": { "key": "uploads/${auth.subject}.png", "method": "PUT", "expiresIn": 900, "contentType": "image/png" },
  "connect": { "s3": "s3" }
}
```

```json
{
  "name": "files",
  "node": "s3/list-objects@1",
  "inputs": { "prefix": "invoices/${auth.subject}/" },
  "connect": { "s3": "s3" }
}
```

`copy-object` streams the bytes through the worker (Bun's client has no server-side copy), so a very large file takes
as long as a download and an upload.

## Errors

The common codes of the catalog standard (`STANDARD.md`); S3's own code is in the message.

| Code | When | Retryable |
|---|---|---|
| `invalid_input` | put-object with no body; a connection without `bucket`; any other refusal of S3's | no |
| `unauthorized` | a wrong key or secret (`InvalidAccessKeyId`, `SignatureDoesNotMatch`, `ExpiredToken`), or a connection without `accessKeyId` or `secretAccessKey` | no |
| `forbidden` | `AccessDenied` | no |
| `not_found` | get-object of a missing key (`NoSuchKey`), or no such bucket (`NoSuchBucket`) | no |
| `conflict` | `PreconditionFailed`, `OperationAborted` | no |
| `rate_limited` | `SlowDown` (S3's 503 for "too many requests") | yes |
| `upstream_unavailable` | a 5xx, a dropped connection, nothing listening | yes |

presign calls nothing, so it fails only for a connection without its keys (`unauthorized`) or bucket
(`invalid_input`).

## Family interfaces

The four nodes implement `storage/put@1`, `storage/get@1`, `storage/delete@1` and `storage/presign@1`. For that,
put-object also takes `body` (the same as `text`) and `contentBase64` (the same as `base64`, at most 5 MB of data);
get-object always answers `contentBase64`; delete-object answers `deleted: true`; presign takes `contentType`. put-object
does not answer the interface's optional `etag`, nor get-object its optional `contentType` (Bun's S3 client gives
neither without a second request).

get-object reads the whole object into memory: hand large files out with a presigned GET instead. `as: "text"`
decodes the bytes as UTF-8; use `base64` for binary objects.

## Connection

`s3`, provider `s3`:

- `accessKeyId`, `secretAccessKey`: the secret travels only into the request signature and never appears in an error.
- `bucket`: every node of the connection works in this bucket.
- `region` (optional): `eu-west-1`, `auto` on R2. Bun's default otherwise.
- `endpoint` (optional): `https://<account>.r2.cloudflarestorage.com`, a MinIO URL, or the fake. Default AWS S3.
  Requests are path-style (`<endpoint>/<bucket>/<key>`).
- `apiBase` (optional): the same as `endpoint`, the name the rest of the catalog uses; `endpoint` wins.

```bash
blokctl connection add s3 --name s3 --field accessKeyId=<id> --field secretAccessKey=<secret> --field bucket=<bucket> --field region=<region>
```

## Running twice

S3 takes no idempotency key, and needs none here: put-object writes the same bytes to the same key again, and
delete-object of a key already gone succeeds. So a replayed step (`ctx.stepStarts` > 1) simply does it again and
ends in the same state.

## Use it

The nodes share `nodes/v1/s3/lib/client.ts`: eject `nodes/v1/s3/` whole. `examples/s3-save-note.json` is ejected as `workflows/v1/s3-save-note/s3-save-note.json`: `PUT /notes/mine` saves the
signed-in caller's text as the object named by their subject and answers a 15-minute download link. The key comes from
`${auth.subject}`, never from the request, so a caller reaches only their own object. It passes `blokctl check`.

## Fake and tests

- `tests/s3.test.ts` runs against `fake/server.ts`, a path-style S3 on `kit/fake-http.ts` that answers S3's XML
  errors: a wrong access key gets 403 `InvalidAccessKeyId`, another bucket 404 `NoSuchBucket`, a missing key 404
  `NoSuchKey`, the key `slow-down` 503 `SlowDown`; a test scripts a bare 5xx or a dropped connection. It checks no
  signature.
- `tests/minio.test.ts` starts its own MinIO in Docker (`blokcat-minio-<random>`, a random port on 127.0.0.1), makes
  the bucket with the `mc` inside the image, runs the nodes against it (SigV4 signing, every byte value through
  base64, presigned PUT and GET with a plain `fetch`, a wrong secret) and removes that one container. The image is
  `pgsty/silo`, MinIO's community fork, as `minio/minio` is no longer pullable; the file is skipped when Docker or the
  image is missing.

```bash
bun test             # from this folder
bun run fake         # the fake alone: prints its endpoint, bucket and access key
```

## Changelog

- 0.3.0: `s3/list-objects@1`, `s3/stat-object@1` and `s3/copy-object@1`.
- 0.2.0: the catalog standard v1. Errors are the common codes (`s3_refused` became `unauthorized`, `forbidden`,
  `not_found`, `conflict` or `invalid_input` by S3's code; `s3_not_found` became `not_found`; `s3_rate_limited`
  became `rate_limited`; `s3_unreachable` became `upstream_unavailable`). put-object without a body, and a connection
  without its keys or bucket, fail with a declared code. The nodes implement the `storage/*@1` interfaces (new
  `body`, `contentBase64` inputs, `contentBase64` and `deleted` outputs, presign `contentType`). `apiBase` works as
  `endpoint`. The shared client moved to `nodes/v1/s3/lib/client.ts`. A `<node>.test.json` beside each contract.
- 0.1.0: `s3/put-object@1`, `s3/get-object@1`, `s3/delete-object@1`, `s3/presign@1`.
