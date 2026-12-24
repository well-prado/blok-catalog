# apitemplate

Make PDFs and images from APITemplate.io templates or from your own HTML.

| Node | What it does | Effects |
|---|---|---|
| `apitemplate/create-pdf@1` | Makes a PDF from a template and its data. `{templateId, data, filename?, expirationMinutes?}` → `{url, ref}` | `apitemplate.render` |
| `apitemplate/create-pdf-from-html@1` | Makes a PDF from HTML; {{name}} in it takes its value from data. `{html, css?, data?, paperSize?, landscape?}` → `{url, ref}` | `apitemplate.render` |
| `apitemplate/create-image@1` | Makes an image from a template, with its layers changed. `{templateId, overrides}` → `{url, pngUrl, ref}` | `apitemplate.render` |

Errors are the catalog's common codes (STANDARD.md), the message in APITemplate.io's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`apitemplate`, provider `apitemplate`:

- `apiKey`: The API key (secret).
- `apiBase`: Optional. Default https://rest.apitemplate.io; the regions have their own, e.g. https://rest-de.apitemplate.io.

```bash
blokctl connection add apitemplate --name apitemplate --field apiKey=<apiKey>
```

The file is kept for a limited time (your plan says how long): fetch it and store it when it must last. A repeated step makes
another file.

## Steps

```json
{ "name": "createPdf", "node": "apitemplate/create-pdf@1", "inputs": { "templateId": "t1", "data": { "name": "Ada" } }, "connect": { "apitemplate": "apitemplate" } }
```

```json
{ "name": "createPdfFromHtml", "node": "apitemplate/create-pdf-from-html@1", "inputs": { "html": "<h1>{{name}}</h1>", "data": { "name": "Ada" } }, "connect": { "apitemplate": "apitemplate" } }
```

```json
{ "name": "createImage", "node": "apitemplate/create-image@1", "inputs": { "templateId": "t2", "overrides": [ { "name": "title", "text": "Hello" } ] }, "connect": { "apitemplate": "apitemplate" } }
```

## Use it

`examples/apitemplate-create-pdf.json` is ejected as `workflows/v1/apitemplate-create-pdf/apitemplate-create-pdf.json`: `POST /apitemplate/create-pdf` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://apitemplate.io/apiv2/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
