# pdf/extract-text@1

Extracts the text of a PDF page by page (pdf.js through unpdf, no DOM or worker): pages picks the 1-based pages to read, maxPages caps how many; all pages when absent. Answers pageCount (of the whole document), pages [{page, text}], text (the pages joined by a blank line) and chars. A scanned page with no text layer answers empty text (no OCR). A document that is not a readable PDF answers invalid_pdf, a password-protected one encrypted_pdf.

- Input: `contentBase64` string (required), `maxPages` integer, `pages` array
- Output: `chars` integer (required), `pageCount` integer (required), `pages` array (required), `text` string (required)
- Errors: `invalid_input`, `invalid_pdf`, `encrypted_pdf`, `too_large`
- Effects: none
- Connections: none
- Packages: `unpdf@3.1.0` (`package.json` and `bun.lock` in this folder)
- Add: `blokctl node add pdf/extract-text@1`

## Example step

```json
{
  "name": "contents",
  "node": "pdf/extract-text@1",
  "inputs": { "contentBase64": "${upload.contentBase64}", "maxPages": 20 }
}
```

`${contents.text}` is ready to send to `llm/chat@1`; `${contents.pages}` keeps the page numbers for citations.

## Notes

- unpdf ships pdf.js built for servers: it runs in Bun and Node.js with no DOM and no worker thread.
- A scanned page (an image) has no text layer: its text is `""`. There is no OCR here.
- Lines end with `\n` where pdf.js sees a line end; pages are joined by a blank line in `text`.
- At most 5,000,000 characters are answered (`too_large`: ask for fewer `pages` or a lower `maxPages`).
