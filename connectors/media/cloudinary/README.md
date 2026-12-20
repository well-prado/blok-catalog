# cloudinary

Uploads images to Cloudinary.

| Node | What it does | Effects |
|---|---|---|
| `cloudinary/upload@1` | Signed `POST /v1_1/{cloud}/image/upload`: `{contentBase64, mimeType?, publicId?, folder?, tags?, transformation?}` → `{status: "uploaded" \| "existing", publicId, version, url, format, width, height, bytes, assetId}` (`url` is the HTTPS delivery URL) | `cloudinary.write` |

The image goes as a `data:` URI in the `file` parameter (at most 5 MB; the type is sniffed for PNG, JPEG, GIF, WebP and
AVIF, else `mimeType`). `transformation` is an incoming transformation in Cloudinary's URL syntax
(`c_limit,w_1600,h_1600/q_auto`), applied before the image is stored.

Errors (common codes): `invalid_input` (refused before sending: not base64, not an image, over 5 MB; Cloudinary's
400 and other 4xx), `unauthorized` (401: an unknown API key or an invalid signature, that is a wrong secret),
`forbidden` (403), `not_found` (404: an unknown cloud name), `rate_limited` (420 or 429), `upstream_unavailable` (5xx,
no answer, a dropped connection), `timeout` (no answer in 60 s). `rate_limited`, `upstream_unavailable` and `timeout`
are retryable: see below.

## Uploading twice

Cloudinary takes no idempotency key. The node makes the upload idempotent another way: when no `publicId` is given it
uses `blok-<sha256(ctx.stepKey)>` (the same on every retry and replay of the step), and it always sends
`overwrite=false`. A step that runs again (a crash, a timeout, a retried `upstream_unavailable`) uploads to the same
public id, and Cloudinary answers the image it already has with `existing: true`; the node answers
`status: "existing"`. So it uploads at any `ctx.stepStarts`, and a retry is safe. Outside a run (no `stepKey`) and
without `publicId`, Cloudinary picks a random id and a repeat stores a second copy. A `publicId` you give must not be
reused for another image: `overwrite=false` keeps the first one.

## Connection

`cloudinary`, provider `cloudinary`:

- `cloudName`, `apiKey`: from the Console.
- `apiSecret`: it signs each request (SHA-1 of the signed parameters sorted by name, joined `k=v&…`, with the secret
  appended) and is never sent nor put in an error.
- `apiBase` (optional): default `https://api.cloudinary.com`; the tests point it at the fake.

```bash
blokctl connection add cloudinary --name cloudinary --field cloudName=<cloud> --field apiKey=<key> --field apiSecret=<secret>
```

## Use it

`examples/cloudinary-avatar.json` is ejected as `workflows/v1/cloudinary-avatar/cloudinary-avatar.json`: `POST
/me/avatar` for a signed-in caller uploads `contentBase64` to `avatars/`, limited to 512×512. Rate limited, every
error code given a status.

## Fake and tests

`fake/server.ts` is the upload endpoint on `kit/fake-http.ts`. It checks the signature as Cloudinary does (401
`Invalid Signature … String to sign - '…'` otherwise), an unknown API key (401) and cloud name (404), keeps what was
uploaded by public id, and answers a known id with `overwrite=false` with that image and `existing: true`. A test
scripts 400, 403, 420, 429, 5xx or a dropped connection. `upload.test.json` holds the cases `blokctl test` runs
without the network.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and credentials
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "avatar",
    "node": "cloudinary/upload@1",
    "inputs": {
      "contentBase64": "${request.body.contentBase64}",
      "folder": "avatars",
      "tags": [
        "avatar"
      ],
      "transformation": "c_limit,w_512,h_512"
    },
    "connect": {
      "cloudinary": "cloudinary"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- First version: `cloudinary/upload@1` (signed image upload; public id from the step and overwrite=false, so a replay never stores twice).
