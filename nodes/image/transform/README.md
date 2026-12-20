# image/transform@1

Resizes, crops and re-encodes an image (JPEG, PNG, WebP, AVIF, GIF or TIFF in; WebP, AVIF, PNG or JPEG out) with sharp. Turns it upright by its EXIF orientation and drops its metadata. Crop is taken first, then resize. Up to 5 MB in and 50 megapixels. Pure: nothing outside changes.

- Input: `contentBase64` string (required), `crop` object, `format` string, `quality` integer, `resize` object
- Output: `bytes` integer (required), `contentBase64` string (required), `format` string (required), `height` integer (required), `mimeType` string (required), `width` integer (required)
- Errors: `invalid_input`
- Effects: none
- Connections: none
- Add: `blokctl node add image/transform@1`

## Notes

- It needs the npm package `sharp` (^0.33, libvips prebuilt for Linux, macOS and Windows): `blokctl node add` adds it to
  the app's `package.json` from `node.json` `dependencies`; the contract declares it in `"uses": {"packages"}`. sharp
  is imported only after the input is checked, so a refused input answers `invalid_input` even without it, and a
  missing sharp is a configuration error (500), not a business error.
- The catalog does not install single-node packages, so `transform.test.json` holds only the cases that need no sharp
  (refusals). The transforms themselves (WebP, AVIF, PNG and JPEG out; resize with each fit; crop, also on an EXIF-rotated
  photo; a crop outside the image and a truncated JPEG answering `invalid_input`) were run against sharp 0.33.5 when
  this version was written.
- The output never carries the input's metadata (EXIF, GPS, XMP): sharp drops it unless asked to keep it.
- Limits: 5 MB in, 50 megapixels (a decompression bomb answers `invalid_input`), 8192 px a side out.
