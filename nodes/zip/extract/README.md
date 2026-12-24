# zip/extract@1

Opens a ZIP archive and answers its files, each as base64, or as text too when text is true. At most 1,000 files and 20 MB unpacked, whatever the archive says of itself; names that climb out of the folder are refused.

- Input: `contentBase64` string (required), `only` string, `text` boolean
- Output: `files` array (required)
- Errors: `invalid_input`, `too_large`
- Effects: none
- Connections: none
- Add: `blokctl node add zip/extract@1`

## Example step

```json
{
  "name": "files",
  "node": "zip/extract@1",
  "inputs": {
    "contentBase64": "${file.contentBase64}",
    "only": ".csv",
    "text": true
  }
}
```

## Notes

- Limits: 5 MB packed, 20 MB unpacked, 1,000 files (`too_large`), counted while unpacking.
- Files kept with a password, or packed with something other than Deflate, are `invalid_input`. So is one whose
  checksum does not match.
