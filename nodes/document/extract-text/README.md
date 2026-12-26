# document/extract-text@1

Extracts the text of a document whose kind the caller does not know: PDF, Word (.docx), OpenDocument (.odt) or RTF, told apart by its bytes, never by its name. Answers kind, text (paragraphs one per line, table cells separated by a tab), chars and pageCount (what the program that saved it wrote down, for Word and OpenDocument; null when nobody did). Headers, footers, comments and deleted text are left out. A scanned PDF answers empty text (no OCR). An old .doc, or a file of another kind, answers invalid_input.

- Input: `contentBase64` string (required)
- Output: `kind` string, `text` string, `chars` integer, `pageCount` integer or null
- Errors: `invalid_input`, `encrypted_document`, `too_large`
- Effects: none
- Connections: none
- Packages: `unpdf@3.1.0` (`package.json` and `bun.lock` in this folder)
- Add: `blokctl node add document/extract-text@1`

## Example step

```json
{ "name": "contents", "node": "document/extract-text@1", "inputs": { "contentBase64": "${request.body.contentBase64}" } }
```

`${contents.text}` is ready for `text/chunk@1` or `llm/chat@1` (the recipe `rag` does both).

## Notes

- For a PDF alone, when you need its pages one by one, use `pdf/extract-text@1`.
- What comes out is the text a reader sees in the body: paragraphs, headings, lists and tables. Headers, footers, comments,
  text deleted under "track changes" and field codes are left out. Numbers of numbered lists are not written out.
- The old binary Word format (`.doc`) is refused with a message that says to save it as `.docx`.
- A hostile file stops at a limit instead of taking the server: what is inside a `.docx` or `.odt` may open to 50 MB at most,
  the text to 5,000,000 characters (`too_large`), and no file outside the document is ever read (XML entities included).
