# quickbooks

Create QuickBooks Online customers and invoices, e-mail an invoice and query any entity through the Accounting API.

| Node | What it does | Effects |
|---|---|---|
| `quickbooks/create-customer@1` | Creates a customer. The display name is unique among customers, vendors and employees. `{displayName, email?, phone?, companyName?, notes?}` → `{id, displayName}` | `quickbooks.write` |
| `quickbooks/create-invoice@1` | Creates an invoice for a customer. `{customerId, lines, dueDate?, email?, memo?}` → `{id, number, totalCents, balanceCents}` | `quickbooks.write` |
| `quickbooks/query@1` | Reads any entity with QuickBooks' query language, up to 1000 rows. `{query}` → `{entity, rows}` | none |
| `quickbooks/verify-webhook@1` | Checks the intuit-signature of a webhook and answers what changed. Reads both of Intuit's formats: the old one and CloudEvents. `{signature, body}` → `{changes}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in QuickBooks Online's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`quickbooks`, provider `quickbooks`:

- `accessToken`: An OAuth 2.0 access token with com.intuit.quickbooks.accounting (secret). BLOK renews it for a connected account.
- `realmId`: The company's id.
- `apiBase`: Optional. Default https://quickbooks.api.intuit.com; the sandbox is https://sandbox-quickbooks.api.intuit.com.

```bash
blokctl connection add quickbooks --name quickbooks --field accessToken=<accessToken> --field realmId=<realmId>
```

## Writing twice

Every create sends a `requestid` made from `ctx.stepKey`: QuickBooks answers a repeated one with the first one's result, so
a retried step creates nothing twice.

## Steps

```json
{ "name": "createCustomer", "node": "quickbooks/create-customer@1", "inputs": { "displayName": "Ada", "email": "ada@example.com" }, "connect": { "quickbooks": "quickbooks" } }
```

```json
{ "name": "createInvoice", "node": "quickbooks/create-invoice@1", "inputs": { "customerId": "67", "lines": [ { "itemId": "1", "amountCents": 1990 } ] }, "connect": { "quickbooks": "quickbooks" } }
```

```json
{ "name": "query", "node": "quickbooks/query@1", "inputs": { "query": "select * from Customer" }, "connect": { "quickbooks": "quickbooks" } }
```

## Use it

`examples/quickbooks-create-customer.json` is ejected as `workflows/v1/quickbooks-create-customer/quickbooks-create-customer.json`: `POST /quickbooks/create-customer` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.intuit.com/app/developer/qbo/docs/api/accounting/all-entities/invoice) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## More steps

Connection fields added in this version:

- `webhookSecret`: Optional. The app's webhook verifier token (secret), for verify-webhook.

```json
{ "name": "verifyWebhook", "node": "quickbooks/verify-webhook@1", "inputs": { "signature": "${request.headers.intuit-signature}", "body": "${request.rawBody}" }, "connect": { "quickbooks": "quickbooks" } }
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add quickbooks --name quickbooks-app --field clientId=... --field clientSecret=...
blokctl connection connect quickbooks --connector quickbooks
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. `realmId` is the company the person picked, and comes with the sign-in.

## Changelog

- 0.2.1: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.2.0: `quickbooks/verify-webhook@1`.
- 0.1.0: first release.
