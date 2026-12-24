# llamaparse

Turn PDFs, scans, slides and spreadsheets into clean Markdown for AI, and pull the fields you name out of them, with LlamaParse.

| Node | What it does | Effects |
|---|---|---|
| `llamaparse/upload-file@1` | Uploads a file for start-parse or start-extract. `{filename, contentBase64, purpose?}` → `{status, fileId?}` | `llamaparse.upload` |
| `llamaparse/start-parse@1` | Starts turning a document into Markdown and text; get-parse answers it. `{fileId?, url?, tier?, version?, pages?, prompt?, languages?, webhookUrl?}` → `{status, jobId?}` | `llamaparse.run` |
| `llamaparse/get-parse@1` | Reads a parse job: how it goes, and once it ends the document's pages. `{jobId, text?}` → `{state, markdown, text, pages, error}` | none |
| `llamaparse/start-extract@1` | Starts pulling the fields of a JSON schema out of a document; get-extract answers them. `{from, schema, tier?, prompt?, pages?, webhookUrl?}` → `{status, jobId?}` | `llamaparse.run` |
| `llamaparse/get-extract@1` | Reads an extract job: how it goes, and once it ends the fields it found. `{jobId}` → `{state, data, error}` | none |
| `llamaparse/verify-webhook@1` | Checks a webhook's signature over the raw body and answers which job it is about. `{signature, body}` → `{eventId, type, jobId}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in LlamaParse's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`llamaparse`, provider `llamaparse`:

- `apiKey`: An API key (secret): llx-...
- `webhookSecret`: Words you choose (secret): the start nodes have LlamaParse sign the webhook with them, and verify-webhook checks it.
- `apiBase`: Optional. https://api.cloud.eu.llamaindex.ai for an EU account; default https://api.cloud.llamaindex.ai.

```bash
blokctl connection add llamaparse --name llamaparse --field apiKey=<apiKey>
```

Every job spends credits by the page, more for the `agentic` tiers. A job takes from seconds to minutes: wait for the webhook, or ask again later.

## Writing twice

LlamaParse takes no idempotency key. So `upload-file`, `start-parse`, `start-extract` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` or `{"status": "maybe_started"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "uploadFile", "node": "llamaparse/upload-file@1", "inputs": { "filename": "nota.pdf", "contentBase64": "b2k=", "purpose": "extract" }, "connect": { "llamaparse": "llamaparse" } }
```

```json
{ "name": "startParse", "node": "llamaparse/start-parse@1", "inputs": { "url": "https://example.com/a.pdf", "tier": "agentic", "pages": "1-3", "prompt": "Keep the tables", "languages": [ "pt" ], "webhookUrl": "https://app.example.com/llama" }, "connect": { "llamaparse": "llamaparse" } }
```

```json
{ "name": "getParse", "node": "llamaparse/get-parse@1", "inputs": { "jobId": "pjb-1", "text": true }, "connect": { "llamaparse": "llamaparse" } }
```

```json
{ "name": "startExtract", "node": "llamaparse/start-extract@1", "inputs": { "from": "dfl-1", "schema": { "type": "object", "properties": { "total": { "type": "number" } } }, "tier": "agentic" }, "connect": { "llamaparse": "llamaparse" } }
```

```json
{ "name": "getExtract", "node": "llamaparse/get-extract@1", "inputs": { "jobId": "ext-1" }, "connect": { "llamaparse": "llamaparse" } }
```

```json
{ "name": "verifyWebhook", "node": "llamaparse/verify-webhook@1", "inputs": { "signature": "${request.headers.lc-signature}", "body": "${request.rawBody}" }, "connect": { "llamaparse": "llamaparse" } }
```

## Use it

`examples/llamaparse-upload-file.json` is ejected as `workflows/v1/llamaparse-upload-file/llamaparse-upload-file.json`: `POST /llamaparse/upload-file` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.llamaindex.ai/llamaparse/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
