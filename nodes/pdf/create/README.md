# pdf/create@1

Builds a simple PDF from blocks laid out top to bottom: title, paragraph (wrapped, left/center/right), table (rows of text, optional bold header), image (PNG or JPEG in base64, scaled to fit) and pageBreak; a block that does not fit goes to a new page. Standard Helvetica fonts (a character they cannot draw becomes ?). Answers the PDF as contentBase64 with its pageCount and size in bytes.

- Input: `author` string, `blocks` array (required), `fontSize` number, `landscape` boolean, `margin` number, `pageSize` string, `title` string
- Output: `contentBase64` string (required), `pageCount` integer (required), `size` integer (required)
- Errors: `invalid_input`, `too_large`
- Effects: none
- Connections: none
- Packages: `pdf-lib@1.17.1` (`package.json` and `bun.lock` in this folder)
- Add: `blokctl node add pdf/create@1`

## Example step

```json
{
  "name": "receipt",
  "node": "pdf/create@1",
  "inputs": {
    "title": "Receipt ${order.id}",
    "blocks": [
      { "type": "title", "text": "Receipt ${order.id}" },
      { "type": "paragraph", "text": "Thank you, ${order.customerName}." },
      { "type": "table", "header": true, "widths": [3, 1, 1], "rows": [["Item", "Qty", "Price"], ["Coffee", "2", "R$ 10,00"]] },
      { "type": "pageBreak" },
      { "type": "paragraph", "text": "Terms and conditions", "bold": true }
    ]
  }
}
```

`${receipt.contentBase64}` is the PDF: hand it to `storage/put@1`, attach it to an email, or answer it from a route.

## Notes

- Fonts are the PDF standard Helvetica and Helvetica-Bold (Latin text with accents, €, quotes): any character they
  cannot draw (CJK, emoji) becomes `?`. For other scripts or a designed layout, render HTML with
  `gotenberg/html-to-pdf@1`.
- Sizes are points (1/72 inch). A block that does not fit goes on a new page; a table row is never split.
- The PDF answered is at most 5 MB (`too_large` otherwise); each image input at most 5 MB.
