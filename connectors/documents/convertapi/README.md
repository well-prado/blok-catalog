# convertapi

Convert files with ConvertAPI: Word, Excel, PowerPoint, HTML, images and web pages to PDF, PDF to Word, Excel, text or images, merge, split, compress and more.

| Node | What it does | Effects |
|---|---|---|
| `convertapi/convert-file@1` | Converts a file and waits for the result, up to 5 minutes. Asked again it converts, and bills, again. `{from, to, url?, filename?, contentBase64?, options?, inline?}` → `{files, cost}` | `convertapi.convert` |
| `convertapi/start-conversion@1` | Starts a long conversion and does not wait; get-conversion answers its files. `{from, to, url?, filename?, contentBase64?, options?, webhookUrl?}` → `{status, jobId}` | `convertapi.convert` |
| `convertapi/get-conversion@1` | Reads a conversion start-conversion began, for 3 hours after it ends. `{jobId}` → `{state, files, error}` | none |
| `convertapi/get-account@1` | Reads how many conversions the plan has and how many are used. `{}` → `{active, total, used}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in ConvertAPI's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`convertapi`, provider `convertapi`:

- `apiToken`: An API token (secret), from convertapi.com/a/api-tokens.
- `apiBase`: Optional. https://eu-v2.convertapi.com keeps files in the EU; default https://v2.convertapi.com.

```bash
blokctl connection add convertapi --name convertapi --field apiToken=<apiToken>
```

A converter is a pair of formats, listed at convertapi.com/conversions with the `options` each takes. Every conversion spends from the plan.

The addresses it answers open without a login for 3 hours: download what you keep, and use `inline` for private files.

## Steps

```json
{ "name": "convertFile", "node": "convertapi/convert-file@1", "inputs": { "from": "docx", "to": "pdf", "url": "https://example.com/a.docx", "options": { "PageRange": "1-3" } }, "connect": { "convertapi": "convertapi" } }
```

```json
{ "name": "startConversion", "node": "convertapi/start-conversion@1", "inputs": { "from": "docx", "to": "pdf", "url": "https://example.com/a.docx", "webhookUrl": "https://app.example.com/convertapi?key=s3" }, "connect": { "convertapi": "convertapi" } }
```

```json
{ "name": "getConversion", "node": "convertapi/get-conversion@1", "inputs": { "jobId": "j1" }, "connect": { "convertapi": "convertapi" } }
```

```json
{ "name": "getAccount", "node": "convertapi/get-account@1", "inputs": {}, "connect": { "convertapi": "convertapi" } }
```

## Use it

`examples/convertapi-convert-file.json` is ejected as `workflows/v1/convertapi-convert-file/convertapi-convert-file.json`: `POST /convertapi/convert-file` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.convertapi.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
