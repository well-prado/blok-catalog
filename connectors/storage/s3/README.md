# s3

Puts, gets, deletes and presigns objects in any S3-compatible store (AWS S3, Cloudflare R2, MinIO) with Bun's
built-in `S3Client` (`import { S3Client } from "bun"`): no npm package.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `s3/put-object@1` | `{key, text \| base64, contentType?}` → `{key, size}` | `s3_refused`, `s3_rate_limited`, `s3_unreachable` | `s3.write` |
| `s3/get-object@1` | `{key, as?: "text" \| "base64"}` → `{key, size, text \| base64}` | `s3_not_found`, `s3_refused`, `s3_rate_limited`, `s3_unreachable` | none |
| `s3/delete-object@1` | `{key}` → `{key}`; a missing key succeeds too | `s3_refused`, `s3_rate_limited`, `s3_unreachable` | `s3.delete` |
| `s3/presign@1` | `{key, method?: "GET" \| "PUT", expiresIn?}` → `{url, method, expiresAt}`, signed locally | none | none |

- `s3_not_found`: no object at that key (`NoSuchKey`).
- `s3_refused`: the store said no: a wrong key or secret (`InvalidAccessKeyId`, `SignatureDoesNotMatch`), no access
  (`AccessDenied`), no such bucket. The message names S3's code.
- `s3_rate_limited`: `SlowDown` (S3's 503 for "too many requests").
- `s3_unreachable`: no answer, a dropped connection, a 5xx.

get-object reads the whole object into memory: hand large files out with a presigned GET instead. `as: "text"`
decodes the bytes as UTF-8; use `base64` for binary objects.

## Connection

`s3`, provider `s3`:

- `accessKeyId`, `secretAccessKey`: the secret travels only into the request signature and never appears in an error.
- `bucket`: every node of the connection works in this bucket.
- `region` (optional): `eu-west-1`, `auto` on R2. Bun's default otherwise.
- `endpoint` (optional): `https://<account>.r2.cloudflarestorage.com`, a MinIO URL, or the fake. Default AWS S3.
  Requests are path-style (`<endpoint>/<bucket>/<key>`).

```bash
blokctl connection add s3 --name s3 --field accessKeyId=<id> --field secretAccessKey=<secret> --field bucket=<bucket> --field region=<region>
```

## Running twice

S3 takes no idempotency key, and needs none here: put-object writes the same bytes to the same key again, and
delete-object of a key already gone succeeds. So a replayed step (`ctx.stepStarts` > 1) simply does it again and
ends in the same state.

## Use it

`examples/s3-save-note.json` is ejected as `workflows/v1/s3-save-note/s3-save-note.json`: `PUT /notes/mine` saves the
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
