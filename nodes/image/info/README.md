# image/info@1

Reads a PNG, JPEG, WebP or GIF image's format, width, height and size from its header, with no package and no decoding, and whether it carries EXIF or text metadata. With stripMetadata it also answers the same image without that metadata (EXIF with any GPS position, XMP, PNG text chunks), its pixels untouched. Answers invalid_input for anything else.

- Input: `contentBase64` string (required), `stripMetadata` boolean
- Output: `animated` boolean, `bytes` integer (required), `contentBase64` string, `format` string (required), `hasMetadata` boolean (required), `height` integer (required), `mimeType` string (required), `strippedBytes` integer, `width` integer (required)
- Errors: `invalid_input`
- Effects: none
- Connections: none
- Add: `blokctl node add image/info@1`

## Notes

- No package: it reads the header bytes only (PNG IHDR, JPEG SOFn, WebP VP8/VP8L/VP8X, GIF screen descriptor), so it is
  fast and safe on any runtime, and never decodes pixels.
- `stripMetadata` removes JPEG APP1 (EXIF and XMP) and COM segments, PNG `eXIf`/`tEXt`/`zTXt`/`iTXt` chunks, and WebP
  `EXIF`/`XMP ` chunks (clearing their VP8X flags and fixing the RIFF size). The pixels are the same bytes.
- Not covered: the EXIF orientation is not applied (a photo stored sideways reports its stored width and height; use
  `image/transform@1` to turn it upright); ICC colour profiles and JPEG APP13 (IPTC) are kept; AVIF, HEIC, TIFF and SVG
  are refused with `invalid_input`; `animated` counts GIF frames by their image descriptors, a heuristic.
