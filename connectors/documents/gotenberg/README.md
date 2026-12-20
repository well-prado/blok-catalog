# gotenberg

HTML to PDF with a self-hosted [Gotenberg](https://gotenberg.dev) (Chromium inside a container): design invoices,
reports and contracts in HTML and CSS, then print them exactly as Chrome would.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `gotenberg/html-to-pdf@1` | `POST /forms/chromium/convert/html`: `{html, headerHtml?, footerHtml?, assets?, paper?, paperWidth?, paperHeight?, margin*?, landscape?, printBackground?, preferCssPageSize?, scale?, pageRanges?, waitDelay?, emulatedMediaType?}` → `{contentBase64, size, pageCount, trace?}` | `invalid_input` (400/413/422: a form value Gotenberg refuses, a bad asset), `unauthorized` (401, or no url), `forbidden`, `not_found` (the Chromium route is off, or the url is not Gotenberg's root), `conflict`, `rate_limited`, `upstream_unavailable` (5xx, no answer, an answer that is not a PDF), `timeout` (60 s), `gotenberg_too_large` (a PDF over 5 MB) | none |

## Connection

`gotenberg`, provider `gotenberg`:

- `url`: the service's base URL, e.g. `http://gotenberg:3000`. Gotenberg is self-hosted, so this field is the
  `apiBase` of the standard: tests point it at the fake.
- `username`, `password` (optional): when Gotenberg runs with `--api-enable-basic-auth` (`GOTENBERG_API_BASIC_AUTH_USERNAME`
  / `_PASSWORD`). They travel only in the `Authorization` header and never appear in an error.

```bash
docker run --rm -p 3000:3000 gotenberg/gotenberg:8
blokctl connection add gotenberg --name gotenberg --field url=http://127.0.0.1:3000
```

## Example step

```json
{
  "name": "pdf",
  "node": "gotenberg/html-to-pdf@1",
  "inputs": {
    "html": "${page.text}",
    "paper": "A4",
    "marginTop": "1.5cm",
    "marginBottom": "1.5cm",
    "printBackground": true,
    "assets": [{ "filename": "logo.png", "contentBase64": "${logo.contentBase64}" }]
  },
  "connect": { "gotenberg": "gotenberg" }
}
```

- `html` is sent as `index.html`; an asset is a file beside it, linked by its name (`<img src="logo.png">`,
  `<link href="style.css">`). Names with a path, or `index.html`/`header.html`/`footer.html`, are refused.
- Lengths: a number is inches; a string carries its unit (`210mm`, `1cm`, `0.5in`, `12pt`, `96px`). `paper` is a
  preset (A3, A4, A5, Letter, Legal, Tabloid); `paperWidth`/`paperHeight` win over it. Gotenberg's default is Letter
  with 0.39 in margins.
- `headerHtml`/`footerHtml` are whole HTML documents Chromium repeats on each page; the classes `pageNumber` and
  `totalPages` print the numbers. Give room for them with `marginTop`/`marginBottom`.
- `ctx.stepKey` goes as `Gotenberg-Trace`, so Gotenberg's log line for a conversion names the run and step; `trace`
  answers it back.

## Retries

The conversion changes nothing outside its answer (`effects: []`), so `rate_limited`, `upstream_unavailable` and
`timeout` are all in `retryable`: running it twice only renders the page twice.

## Use it

`examples/invoice-pdf.json` is ejected as `workflows/v1/invoice-pdf/invoice-pdf.json`: `POST /invoices/pdf` renders
`templates/invoice.html` with `render/template@1` and prints it, with page numbers in the footer.

## Fake and tests

`fake/server.ts` is Gotenberg's `/forms/chromium/convert/html` on `kit/fake-http.ts`: it reads the multipart form,
refuses a length it cannot parse (400, in Gotenberg's words) or a missing `index.html`, checks basic auth when started
with a credential, and answers a real minimal PDF with one page per `class="page"` element. A test scripts 403, 404,
409, 413, 429, 5xx, a dropped connection, an over-size PDF and a timeout.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, to bind as url
```

## Changelog

- 0.1.0 (2026-12-20): first version, `gotenberg/html-to-pdf@1`.
