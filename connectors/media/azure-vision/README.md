# azure-vision

Reads the text in images (OCR) with Azure AI Vision.

| Node | What it does | Effects |
|---|---|---|
| `azure-vision/ocr@1` | `POST {endpoint}/computervision/imageanalysis:analyze?features=read&api-version=2024-02-01`: `{contentBase64}` (raw bytes, `application/octet-stream`) or `{url}` (JSON) → `{text, lines: [{text, polygon: [{x, y}], confidence}], width, height, modelVersion}` | `azure-vision.read` |

`text` is every line in Azure's reading order, joined by newlines; each line keeps its bounding polygon (four corners,
clockwise from the top left, in pixels) and the mean confidence of its words.

Errors (common codes): `invalid_input` (refused before sending: both or neither input, a url that is not http(s), not
base64, over 5 MB; Azure's 400 with its inner code, such as `InvalidImageUrl`, `InvalidImageFormat`,
`InvalidImageSize`), `unauthorized` (401: a wrong key or a key of another region), `quota_exceeded` (403 "Out of
call volume quota": the free tier's monthly calls are used up), `forbidden` (any other 403), `not_found` (404: a wrong
endpoint), `rate_limited` (429, with `Retry-After`), `upstream_unavailable` (5xx, no answer, a dropped connection),
`timeout` (no answer in 30 s). `rate_limited`, `upstream_unavailable` and `timeout` are retryable.

## Why Image Analysis 4.0 and not Read 3.2

Read 3.2 is asynchronous: a POST answers `202` with an `Operation-Location` to poll until the result is ready, which
in a node means a loop with sleeps, or a `wait` step. Image Analysis 4.0's `read` feature answers in the same request,
with the same OCR model, for images (not multi-page PDFs). For PDFs or many pages, use Document Intelligence.
`api-version=2024-02-01` is the GA version of the 4.0 API.

## Connection

`azureVision`, provider `azure-vision`:

- `endpoint`: the resource's endpoint, e.g. `https://<name>.cognitiveservices.azure.com` (an AI Vision resource, or a
  multi-service AI resource, in a region that offers Image Analysis 4.0).
- `key`: one of the resource's two keys. It travels only in the `Ocp-Apim-Subscription-Key` header and never appears
  in an error.
- `apiBase` (optional): overrides `endpoint` (a proxy, or the fake).

```bash
blokctl connection add azure-vision --name azureVision --field endpoint=https://<name>.cognitiveservices.azure.com --field key=<key>
```

## Calling twice

The node only reads: Azure keeps nothing, so a retry costs one more billed call and nothing else; `timeout` is
retryable too. With `url`, Azure downloads the image itself: the URL must be reachable from the internet.

## Use it

`examples/azure-vision-receipt.json` is ejected as `workflows/v1/azure-vision-receipt/azure-vision-receipt.json`:
`POST /receipts/read` for a signed-in caller answers the text of `contentBase64`. Rate limited, every error code given
a status.

## Fake and tests

`fake/server.ts` is the analyze endpoint on `kit/fake-http.ts`: a wrong key answers 401, a wrong api-version or
feature 400, a bad url 400 `InvalidImageUrl`, an empty body 400 `InvalidImageSize`, a url with `blank` an empty
`readResult`, anything else a two-line receipt. A test scripts 400, 403 (quota and other), 404, 429, 5xx or a dropped
connection. `ocr.test.json` holds the cases `blokctl test` runs without the network.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "ocr",
    "node": "azure-vision/ocr@1",
    "inputs": {
      "contentBase64": "${request.body.contentBase64}"
    },
    "connect": {
      "azureVision": "azureVision"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- First version: `azure-vision/ocr@1` (Image Analysis 4.0 synchronous read, api-version 2024-02-01; bytes or url in, text and lines with polygons out).
