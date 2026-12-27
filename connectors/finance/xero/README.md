# xero

Create Xero invoices, upsert contacts and list invoices through the Accounting API.

| Node | What it does | Effects |
|---|---|---|
| `xero/upsert-contact@1` | Creates a contact, or updates the one with the same name, number or id. `{name, contactId?, email?, firstName?, lastName?, accountNumber?}` → `{id, name}` | `xero.write` |
| `xero/create-invoice@1` | Creates a sales invoice (or a bill to pay), as a draft unless authorise is true. `{contactId, lines, kind?, dueDate?, reference?, currency?, authorise?}` → `{id, number, invoiceStatus, totalCents}` | `xero.write` |
| `xero/list-invoices@1` | Lists invoices, 100 a page. `{statuses?, contactId?, page?}` → `{invoices}` | none |
| `xero/verify-webhook@1` | Checks the x-xero-signature of a webhook and answers its events. `{signature, body}` → `{events}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Xero's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`xero`, provider `xero`:

- `accessToken`: An OAuth 2.0 access token with accounting.transactions and accounting.contacts (secret). BLOK renews it for a connected account.
- `tenantId`: The organisation's tenant id. A connected account has it from the organisation the person picks.
- `apiBase`: Optional. Default https://api.xero.com; the tests point it at the fake.

```bash
blokctl connection add xero --name xero --field accessToken=<accessToken> --field tenantId=<tenantId>
```

## Writing twice

Every write sends `ctx.stepKey` as `Idempotency-Key`, so a retried step creates nothing twice.

## Steps

```json
{ "name": "upsertContact", "node": "xero/upsert-contact@1", "inputs": { "name": "Ada", "email": "ada@example.com" }, "connect": { "xero": "xero" } }
```

```json
{ "name": "createInvoice", "node": "xero/create-invoice@1", "inputs": { "contactId": "c1", "lines": [ { "description": "Mug", "quantity": 1, "unitCents": 1990, "accountCode": "200" } ], "dueDate": "2027-01-10", "authorise": true }, "connect": { "xero": "xero" } }
```

```json
{ "name": "listInvoices", "node": "xero/list-invoices@1", "inputs": { "statuses": [ "AUTHORISED" ] }, "connect": { "xero": "xero" } }
```

## Use it

`examples/xero-upsert-contact.json` is ejected as `workflows/v1/xero-upsert-contact/xero-upsert-contact.json`: `POST /xero/upsert-contact` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.xero.com/documentation/api/accounting/overview) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## More steps

Xero tests a webhook's address with good and bad signatures before it uses it, and wants an empty 200 or 401 within 5 seconds: map
`invalid_signature` to 401 in the route and leave the work to a queue.

Connection fields added in this version:

- `webhookSecret`: Optional. The webhook's signing key (secret), for verify-webhook.

```json
{ "name": "verifyWebhook", "node": "xero/verify-webhook@1", "inputs": { "signature": "${request.headers.x-xero-signature}", "body": "${request.rawBody}" }, "connect": { "xero": "xero" } }
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add xero --name xero-app --field clientId=... --field clientSecret=...
blokctl connection connect xero --connector xero
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. With more than one organisation, BLOK shows a page to pick one, and its
`tenantId` goes with the token (BLOK 3.0.0-beta.43 on). An app created before 2 March
2026 may still use the old `accounting.transactions`.

## Changelog

- 0.3.0 (Plane CAT-112): the person picks the organisation when they sign in, and nobody types its `tenantId`.
- 0.2.1 (Plane CAT-104): a token without the scope a Node needs is `forbidden`, not `unauthorized`.
  `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.2.0: `xero/verify-webhook@1`.
- 0.1.0: first release.
