# textract

Read the text of a scanned page, and the fields of invoices and receipts, with Amazon Textract.

| Node | What it does | Effects |
|---|---|---|
| `textract/read-text@1` | Reads a page's text, line by line. `{contentBase64?, s3?}` → `{text, lines}` | none |
| `textract/read-invoice@1` | Reads an invoice's or a receipt's fields and its items. `{contentBase64?, s3?}` → `{fields, items}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Amazon Textract's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. AWS answers most refusals with HTTP 400 and a type: the type picks the common code.

## Connection

`textract`, provider `aws`:

- `region`: The AWS region, e.g. us-east-1 or sa-east-1.
- `accessKeyId`: An IAM access key id allowed textract:DetectDocumentText and textract:AnalyzeExpense.
- `secretAccessKey`: Its secret access key (secret).
- `sessionToken`: Optional. The session token of temporary credentials (secret).
- `apiBase`: Optional. Default https://textract.<region>.amazonaws.com; the tests point it at the fake.

```bash
blokctl connection add aws --name textract --field region=<region> --field accessKeyId=<accessKeyId> --field secretAccessKey=<secretAccessKey>
```

These calls read one page: PNG, JPEG, TIFF or a PDF of a single page.

Every request is signed with AWS Signature Version 4 by `lib/sigv4.ts`: `node:crypto` only, no SDK.

## Steps

```json
{ "name": "readText", "node": "textract/read-text@1", "inputs": { "contentBase64": "b2k=" }, "connect": { "textract": "textract" } }
```

```json
{ "name": "readInvoice", "node": "textract/read-invoice@1", "inputs": { "s3": { "bucket": "in", "key": "a.png" } }, "connect": { "textract": "textract" } }
```

## Use it

`examples/textract-read-text.json` is ejected as `workflows/v1/textract-read-text/textract-read-text.json`: `POST /textract/read-text` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.aws.amazon.com/textract/latest/dg/API_Reference.html) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
