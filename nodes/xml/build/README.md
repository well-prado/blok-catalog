# xml/build@1

Builds an XML document from JSON, the way xml/parse@1 answers it: @name for attributes, #text for text beside them, a list for an element that repeats. Text is escaped.

- Input: `declaration` boolean, `indent` boolean, `value` object (required)
- Output: `xml` string (required)
- Errors: `invalid_input`
- Effects: none
- Connections: none
- Packages: `fast-xml-parser@5.12.1` (`package.json` and `bun.lock` in this folder)
- Add: `blokctl node add xml/build@1`

## Example step

```json
{
  "name": "body",
  "node": "xml/build@1",
  "inputs": {
    "value": {
      "order": {
        "@id": "${order.id}",
        "item": "${order.items}"
      }
    }
  }
}
```

## Notes

- It reads what `xml/parse@1` answers, so a document goes there and back.
- An element with no text is written `<a/>`. A name that is not an XML name is refused: it could add markup.
