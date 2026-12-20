# pdf/merge@1

Joins PDFs (contentBase64 each), in the order given, into one PDF; pages picks and orders the pages taken from a document (1-based, repeats allowed), all of them when absent. Answers the merged PDF as contentBase64 with its pageCount and size in bytes. A document that is not a readable PDF answers invalid_pdf, a password-protected one encrypted_pdf.

- Input: `documents` array (required), `title` string
- Output: `contentBase64` string (required), `pageCount` integer (required), `size` integer (required)
- Errors: `invalid_input`, `invalid_pdf`, `encrypted_pdf`, `too_large`
- Effects: none
- Connections: none
- Packages: `pdf-lib@1.17.1` (`package.json` and `bun.lock` in this folder)
- Add: `blokctl node add pdf/merge@1`

## Example step

```json
{
  "name": "bundle",
  "node": "pdf/merge@1",
  "inputs": {
    "title": "Contract ${contract.id}",
    "documents": [
      { "contentBase64": "${cover.contentBase64}" },
      { "contentBase64": "${signed.contentBase64}", "pages": [1, 2] }
    ]
  }
}
```

## Notes

- `pages` are 1-based and may repeat or reorder; a page the document does not have answers `invalid_input`.
- The error message names the document at fault (`documents[1] is encrypted`).
- Every input and the PDF answered are at most 5 MB (`too_large` when the merge passes it).
