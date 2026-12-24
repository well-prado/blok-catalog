# xml/parse@1

Turns XML into JSON. Text stays text (no number is guessed), attributes come as @name, an element's text beside attributes as #text, and an element that repeats as a list; list names the elements that are always lists, even with one or none beside them. Entities a document declares for itself are refused.

- Input: `keepPrefix` boolean, `list` array, `xml` string (required)
- Output: `value` any (required)
- Errors: `invalid_input`
- Effects: none
- Connections: none
- Packages: `fast-xml-parser@5.12.1` (`package.json` and `bun.lock` in this folder)
- Add: `blokctl node add xml/parse@1`

## Example step

```json
{
  "name": "note",
  "node": "xml/parse@1",
  "inputs": {
    "xml": "${request.rawBody}",
    "list": [
      "det"
    ]
  }
}
```

## Notes

- `<a k="1">x</a>` is `{"a": {"@k": "1", "#text": "x"}}`; `<a>x</a>` is `{"a": "x"}`.
- An element that comes once is not a list. Name it in `list` when it may repeat, so a workflow reads it one way.
- Values stay text: `010.50` is not turned into a number.
