# mindee

Read invoices, receipts, IDs and any other document into fields with a Mindee extraction model.

| Node | What it does | Effects |
|---|---|---|
| `mindee/extract-document@1` | Queues a document for an extraction model. `{modelId, url?, contentBase64?, filename?, alias?, rawText?}` → `{jobId, status}` | `mindee.extract` |
| `mindee/get-extraction@1` | Reads what a queued document gave: its fields once processed. `{jobId}` → `{status, fields?, text?, pages?, error?}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Mindee's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. 402 is `quota_exceeded`.

## Connection

`mindee`, provider `mindee`:

- `apiKey`: The API key (secret), sent as it is in Authorization.
- `apiBase`: Optional. Default https://api-v2.mindee.net; the tests point it at the fake.

```bash
blokctl connection add mindee --name mindee --field apiKey=<apiKey>
```

A document takes some seconds: `extract-document` queues it and answers a job, and `get-extraction` reads the fields once it is
`processed`. A repeated step queues the document again and spends its pages again.

## Steps

```json
{ "name": "extractDocument", "node": "mindee/extract-document@1", "inputs": { "modelId": "m1", "contentBase64": "b2k=", "filename": "a.pdf" }, "connect": { "mindee": "mindee" } }
```

```json
{ "name": "getExtraction", "node": "mindee/get-extraction@1", "inputs": { "jobId": "j1" }, "connect": { "mindee": "mindee" } }
```

## Use it

`examples/mindee-extract-document.json` is ejected as `workflows/v1/mindee-extract-document/mindee-extract-document.json`: `POST /mindee/extract-document` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.mindee.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
