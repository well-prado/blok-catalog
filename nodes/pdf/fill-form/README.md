# pdf/fill-form@1

Fills a PDF's AcroForm fields by name: a text field takes a string, a checkbox true or false, a radio group or dropdown one of its options, a multi-select list an array of options. flatten turns the filled fields into page content nobody can edit. A field the PDF does not have, an option it does not offer or text over a field's max length answers invalid_input (naming the fields or options it has). Answers the filled PDF as contentBase64 with its pageCount, size in bytes and the names filled.

- Input: `contentBase64` string (required), `fields` object (required), `flatten` boolean
- Output: `contentBase64` string (required), `filled` array (required), `pageCount` integer (required), `size` integer (required)
- Errors: `invalid_input`, `invalid_pdf`, `encrypted_pdf`, `too_large`
- Effects: none
- Connections: none
- Packages: `pdf-lib@1.17.1` (`package.json` and `bun.lock` in this folder)
- Add: `blokctl node add pdf/fill-form@1`

## Example step

```json
{
  "name": "filled",
  "node": "pdf/fill-form@1",
  "inputs": {
    "contentBase64": "${template.contentBase64}",
    "fields": { "client.name": "${request.body.name}", "agree": true, "plan": "pro" },
    "flatten": true
  }
}
```

## Notes

- Field names are the PDF's full names (`client.name` for a field `name` under `client`). A name the PDF does not
  have answers `invalid_input` listing the names it has, so a workflow author can fix the mapping from the error.
- Values: a string or number for text fields (checked against the field's max length), `true`/`false` (or
  `"yes"`/`"no"`, `"on"`/`"off"`, `1`/`0`) for checkboxes, one option for radio groups and dropdowns (any text for an
  editable dropdown), an array of options for a multi-select list.
- The values are drawn with Helvetica: a character it cannot draw (CJK, emoji) answers `invalid_input`.
- Without `flatten` the fields stay editable; with it they become page content and the PDF has no form left.
