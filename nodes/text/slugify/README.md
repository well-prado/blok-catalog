# text/slugify@1

Turns a title into a URL slug: lowercase ASCII words joined by dashes, accents removed, at most maxLength characters (cut at a dash). Answers empty_slug when nothing is left.

- Input: `maxLength` integer, `separator` string, `text` string (required)
- Output: `slug` string (required)
- Errors: `empty_slug`
- Effects: none
- Connections: none
- Add: `blokctl node add text/slugify@1`
