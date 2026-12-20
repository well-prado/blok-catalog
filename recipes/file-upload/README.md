# file-upload

Uploads that go straight from the browser to the bucket, for signed-in users: the app signs a short PUT URL, keeps a
pending row for the file, and marks it ready only once it has seen the object in the bucket with the size the user
declared. The bytes never pass through the app. No node code: the core's `id/uuid@1` and `db/*`, and the s3
connector (`s3/presign@1`, `s3/get-object@1`, `s3/delete-object@1`).

| Workflow | What it does |
|---|---|
| `POST /uploads` | `{filename, contentType, size}` (size at most 10 MB; 400 otherwise): signs a 15-minute PUT URL for `uploads/<user>/<id>`, bound to that Content-Type, and keeps a `pending` row; 201 `{id, status: "pending", upload: {url, method: "PUT", headers: {"Content-Type"}, expiresAt}}` |
| `POST /uploads/:id/complete` | Reads the object from the bucket: 409 while it is not there; a file of another size than declared is deleted and answered 422 `size_mismatch`; else the upload is `ready` (200, the upload). Confirming a ready upload again answers it unchanged |
| `GET /uploads/:id` | The upload (`filename`, `contentType`, `size`, `status`, `createdAt`, `readyAt`) and, once it is `ready`, `downloadUrl`, a GET link that works for 5 minutes, with `downloadExpiresAt` |

All three need a signed-in user (`auth: required`), and an upload is found only by its owner: another user's id is a
404. The object key is made from the subject and the upload id, never from the filename, so a user cannot write over
another's file or pick a path.

```bash
blokctl add recipe file-upload          # also adds the s3 connector
blokctl connection add s3 --name s3 --field accessKeyId=<id> --field secretAccessKey=<secret> --field bucket=<bucket> --field region=<region>
blokctl dev --workers
```

The bucket's CORS rules must let the page's origin PUT (`AllowedMethods: PUT`, `AllowedHeaders: Content-Type`). In
the page:

```js
const { id, upload } = await api("POST", "/uploads", { filename: file.name, contentType: file.type, size: file.size });
await fetch(upload.url, { method: "PUT", headers: upload.headers, body: file });
await api("POST", `/uploads/${id}/complete`);
```

Why the size is declared first: a presigned PUT cannot cap the size of what is sent, so the confirm compares what
the bucket holds with what the user said, and a file that does not match is deleted, never marked ready. With the
10 MB cap on the declaration, nothing larger is ever kept.

A bucket outage while confirming (a 5xx, S3's `SlowDown`) makes the confirm a durable run that is retried in the
background (`serve --workers`, or `dev --workers`): the route answers 202 and the upload turns `ready` by itself.

Things to change:

- **The size cap.** `size`'s `maximum` in `start.json`. `s3/get-object@1` reads the whole object to learn its size
  (the s3 connector has no HEAD node yet), which is fine for files of a few MB; for large files, add a HEAD node to
  the connector before raising the cap.
- **Another store.** `s3/presign@1` implements `storage/presign@1`, as the presign nodes of `azure-blob` and `gcs`
  do (and the get and delete nodes `storage/get@1` and `storage/delete@1`): `blokctl add connector azure-blob`
  (or `gcs`), then change each step's `node` and `connect`. R2 and MinIO need no change: they are the s3 connector
  with `endpoint`.
- **Only images.** `blokctl node add image/info@1` (a single node of the catalog) reads an image's format, width
  and height from its bytes. Narrow `contentType`'s `pattern` in `start.json` to `^image/(png|jpeg|webp|gif)$`, and
  add a step to `complete.json` after `removed`, with `"invalid_input": 422` in its trigger's `errors` (the node's
  answer to bytes that are not an image):

  ```json
  { "name": "image", "node": "image/info@1", "inputs": { "contentBase64": "${object.contentBase64}" } }
  ```

  Keep `${image.width}` and `${image.height}` in the row if pages need them. The recipe does not depend on it.
- **Who sees a file.** `queries/uploads/mine.sql` limits each upload to its owner; for files shared by a team, join
  your teams table there.
- **Stale uploads.** A `pending` row whose URL expired never turns ready; a cron workflow can delete rows older than
  a day with `db/write@1` (and their objects with `s3/delete-object@1`).

Tested by `tests/file-upload.test.ts` against the s3 connector's fake: the URL (bucket, key, credential and expiry,
no secret in it), the PUT straight to the bucket, the confirm (twice), the download link; a confirm before the file
is there (409, still pending); a file of another size (deleted, 422); another user's upload (404) and no user (401);
a size over the cap or a content type with a line break (400); and a bucket outage retried until the upload is
ready.
