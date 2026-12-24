# html/extract@1

Takes values out of HTML by CSS selector: an element's text, one of its attributes or its inner HTML, the first match or all of them. With each, one record per element it matches, fields looked up inside it. Give html, e.g. an http/request@1 answer's text.

- Input: `each` string, `fields` object (required), `html` string (required)
- Output: `records` array (required)
- Errors: `invalid_input`
- Effects: none
- Connections: none
- Packages: `cheerio@1.2.0` (`package.json` and `bun.lock` in this folder)
- Add: `blokctl node add html/extract@1`

## Example step

```json
{
  "name": "products",
  "node": "html/extract@1",
  "inputs": {
    "html": "${page.body}",
    "each": "li.product",
    "fields": {
      "name": {
        "selector": "h2"
      },
      "url": {
        "selector": "a",
        "attribute": "href"
      },
      "tags": {
        "selector": ".tag",
        "all": true
      }
    }
  }
}
```

## Notes

- `${page.body}` is the text an `http/request@1` step answered. For a page's whole text use `html/to-text@1` or
  `web/fetch-readable@1`.
- Text comes with its white space folded. A field that finds nothing is `null` (an empty list with `all`).
- Scripts in the page never run, so a page built in JavaScript has little to extract: `jina/read-page@1` renders it.
