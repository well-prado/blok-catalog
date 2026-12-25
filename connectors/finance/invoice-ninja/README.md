# invoice-ninja

Create clients and invoices in Invoice Ninja, e-mail them and see which ones are paid.

| Node | What it does | Effects |
|---|---|---|
| `invoice-ninja/create-client@1` | Adds a client with one contact. `{name, email?, firstName?, lastName?, phone?, vatNumber?, currencyId?}` → `{status, id?, number?}` | `invoiceninja.write` |
| `invoice-ninja/create-invoice@1` | Writes an invoice; with send it is e-mailed to the client too. `{clientId, items, date?, dueDate?, number?, publicNotes?, send?}` → `{status, invoice?}` | `invoiceninja.write` |
| `invoice-ninja/list-invoices@1` | Lists invoices, by client or status, a page at a time. `{clientId?, clientStatus?, number?, limit?, page?}` → `{invoices, total}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Invoice Ninja's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`invoiceninja`, provider `invoice-ninja`:

- `token`: An API token (secret): Settings, Account Management, API Tokens.
- `apiBase`: Optional. Default https://invoicing.co; your own server's address.

```bash
blokctl connection add invoice-ninja --name invoiceninja --field token=<token>
```

## Writing twice

Invoice Ninja takes no idempotency key. So `create-client`, `create-invoice` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createClient", "node": "invoice-ninja/create-client@1", "inputs": { "name": "Acme", "email": "ada@example.com" }, "connect": { "invoiceninja": "invoiceninja" } }
```

```json
{ "name": "createInvoice", "node": "invoice-ninja/create-invoice@1", "inputs": { "clientId": "c1", "items": [ { "description": "Work", "price": 100.5 } ], "send": true }, "connect": { "invoiceninja": "invoiceninja" } }
```

```json
{ "name": "listInvoices", "node": "invoice-ninja/list-invoices@1", "inputs": { "clientStatus": "unpaid" }, "connect": { "invoiceninja": "invoiceninja" } }
```

## Use it

`examples/invoice-ninja-create-client.json` is ejected as `workflows/v1/invoice-ninja-create-client/invoice-ninja-create-client.json`: `POST /invoice-ninja/create-client` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://api-docs.invoicing.co) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.1: a wrong token (HTTP 403 `Invalid token`) is `unauthorized`, not `forbidden`.
- 0.1.0: first release.
