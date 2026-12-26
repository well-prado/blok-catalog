# hubspot

Searches, reads, creates, updates and links any object of HubSpot CRM (contacts, companies, deals, tickets, notes, tasks)
through the CRM v3 API, and checks the webhooks HubSpot sends.

| Node | What it does | Effects |
|---|---|---|
| `hubspot/upsert-contact@1` | `POST /crm/v3/objects/contacts/batch/upsert` with `idProperty: "email"`: `{email, properties?}` → `{status: "created" \| "updated", id, email}` | `hubspot.write` |
| `hubspot/create-deal@1` | `POST /crm/v3/objects/deals`: `{properties: {dealname, ...}, contactId?}` → `{status: "created", id, createdAt}`; `contactId` adds the HubSpot-defined deal-to-contact association (type 3) | `hubspot.write` |
| `hubspot/get-contact@1` | `GET /crm/v3/objects/contacts/{id}` (or `?idProperty=email`): `{id? \| email?, properties?}` → `{id, properties, createdAt, updatedAt, archived}` | none |
| `hubspot/search-objects@1` | Finds objects by text or by their properties, one page at a time. `{objectType, query?, filters?, properties?, sortBy?, descending?, limit?, after?}` → `{total, objects, nextAfter}` | none |
| `hubspot/get-object@1` | Reads one object by id, or by a unique property such as a contact's email. `{objectType, objectId, idProperty?, properties?, associations?}` → `{object, links}` | none |
| `hubspot/create-object@1` | Creates an object, linked to others when asked. `{objectType, properties, linkTo?}` → `{status, id?}` | `hubspot.write` |
| `hubspot/update-object@1` | Changes an object's properties. Only those given change. `{objectType, objectId, idProperty?, properties}` → `{object}` | `hubspot.write` |
| `hubspot/archive-object@1` | Moves an object to HubSpot's recycle bin, where it can be restored for 90 days. `{objectType, objectId}` → `{archived}` | `hubspot.delete` |
| `hubspot/link-objects@1` | Links two objects with HubSpot's usual label. Repeating it leaves one link. `{fromType, fromId, toType, toId}` → `{linked}` | `hubspot.write` |
| `hubspot/add-note@1` | Writes a note in the timeline of a contact, company, deal or ticket. `{body, linkTo, ownerId?, at?}` → `{status, id?}` | `hubspot.write` |
| `hubspot/verify-webhook@1` | Checks the X-HubSpot-Signature-v3 of a webhook (5 minutes at most) and answers its events, parsed. `{signature, timestamp, url, method?, body}` → `{events}` | none |

Errors, the same on every node, are the catalog's common codes (STANDARD.md), the message in HubSpot's words:
`invalid_input` (400 `VALIDATION_ERROR`, 422, or a 207 whose input failed), `unauthorized` (401), `forbidden` (403
`MISSING_SCOPES`), `not_found` (404: an unknown contact), `conflict` (409: a contact with that email exists),
`provider_rejected` (any other 4xx), `rate_limited` (429; HubSpot's message names the limit hit),
`upstream_unavailable` (no answer, a dropped connection, a 5xx).

## Connection

`hubspot`, provider `hubspot`:

- `token`: a private app access token with `crm.objects.contacts.read`, `crm.objects.contacts.write` and
  `crm.objects.deals.write`. It travels only in the `Authorization` header and never appears in an error.
- `clientSecret` (optional): the app's client secret. Needed by `verify-webhook`.
- `apiBase` (optional): default `https://api.hubapi.com`; the tests point it at the fake.

```bash
blokctl connection add hubspot --name hubspot --field token=<private app token>
```

## Writing twice

`upsert-contact` is keyed by email, so running it again updates the same contact: it always acts. (After a lost answer
the replay reports `updated` for a contact the first try created.) HubSpot takes no idempotency key on deal creation, so
`create-deal` creates only when `ctx.stepStarts` is 1; a step that has started before answers
`{"status": "maybe_created"}`, and `upstream_unavailable` says the deal may have been created.

## Steps

```json
{ "name": "contact", "node": "hubspot/upsert-contact@1", "inputs": { "email": "${request.body.email}", "properties": { "firstname": "${request.body.name}" } }, "connect": { "hubspot": "hubspot" } }
```

```json
{ "name": "deal", "node": "hubspot/create-deal@1", "inputs": { "properties": { "dealname": "Website lead", "pipeline": "default", "dealstage": "appointmentscheduled" }, "contactId": "${contact.id}" }, "connect": { "hubspot": "hubspot" } }
```

```json
{ "name": "who", "node": "hubspot/get-contact@1", "inputs": { "email": "${request.body.email}", "properties": ["firstname", "lifecyclestage"] }, "connect": { "hubspot": "hubspot" } }
```

## Use it

`examples/hubspot-lead.json` is ejected as `workflows/v1/hubspot-lead/hubspot-lead.json`: `POST /hubspot/leads` upserts
the contact by email, then opens a deal associated with it (`${contact.id}`). It passes `blokctl check`, and ran in
`blokctl dev` against the fake.

## Fake and tests

`fake/server.ts` is the three endpoints on `kit/fake-http.ts`: a wrong token answers 401 `INVALID_AUTHENTICATION`, an
invalid email or an unknown property 400 `VALIDATION_ERROR`, a deal without `dealname` or with an unknown contact 400,
an unknown contact 404 `OBJECT_NOT_FOUND`; `fake.limit()` answers the next request 429 `RATE_LIMIT`; a test scripts 207,
403, 409, 5xx or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token
```

## More steps

The token needs `crm.objects.<type>.read` or `.write` for each type used, and `tickets` for tickets. A new object shows in
`search-objects` a few seconds after it is made. `verify-webhook` signs the address as HubSpot calls it: give the full
public `https://` address, query string included.

```json
{ "name": "searchObjects", "node": "hubspot/search-objects@1", "inputs": { "objectType": "deals", "filters": [ { "property": "amount", "operator": "GT", "value": "50" } ], "properties": [ "dealname", "amount" ], "sortBy": "createdate", "descending": true, "limit": 10 }, "connect": { "hubspot": "hubspot" } }
```

```json
{ "name": "getObject", "node": "hubspot/get-object@1", "inputs": { "objectType": "deals", "objectId": "9", "properties": [ "dealname", "amount" ], "associations": [ "contacts" ] }, "connect": { "hubspot": "hubspot" } }
```

```json
{ "name": "createObject", "node": "hubspot/create-object@1", "inputs": { "objectType": "tickets", "properties": { "subject": "Broken", "hs_pipeline_stage": "1" }, "linkTo": [ { "objectType": "contacts", "objectId": "42" } ] }, "connect": { "hubspot": "hubspot" } }
```

```json
{ "name": "updateObject", "node": "hubspot/update-object@1", "inputs": { "objectType": "deals", "objectId": "9", "properties": { "dealstage": "closedwon" } }, "connect": { "hubspot": "hubspot" } }
```

```json
{ "name": "archiveObject", "node": "hubspot/archive-object@1", "inputs": { "objectType": "contacts", "objectId": "42" }, "connect": { "hubspot": "hubspot" } }
```

```json
{ "name": "linkObjects", "node": "hubspot/link-objects@1", "inputs": { "fromType": "contacts", "fromId": "42", "toType": "companies", "toId": "7" }, "connect": { "hubspot": "hubspot" } }
```

```json
{ "name": "addNote", "node": "hubspot/add-note@1", "inputs": { "body": "Called", "linkTo": [ { "objectType": "contacts", "objectId": "42" } ], "at": "2026-12-01T00:00:00Z" }, "connect": { "hubspot": "hubspot" } }
```

```json
{ "name": "verifyWebhook", "node": "hubspot/verify-webhook@1", "inputs": { "signature": "${request.headers.x-hubspot-signature-v3}", "timestamp": "${request.headers.x-hubspot-request-timestamp}", "url": "https://app.example.com/hubspot/events", "body": "${request.rawBody}" }, "connect": { "hubspot": "hubspot" } }
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add hubspot --name hubspot-app --field clientId=... --field clientSecret=...
blokctl connection connect hubspot --connector hubspot
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. The scopes cover contacts, companies and deals. For tickets or custom objects add
`crm.objects.tickets.read`, `crm.objects.custom.read` and their `.write` in blok.json, and in the app.

## Changelog

- 0.3.1: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.3.0: `hubspot/search-objects@1`, `hubspot/get-object@1`, `hubspot/create-object@1`, `hubspot/update-object@1`, `hubspot/archive-object@1`, `hubspot/link-objects@1`, `hubspot/add-note@1` and `hubspot/verify-webhook@1` (new connection field `clientSecret`).
- 0.2.0: catalog standard v1. Common error codes: `hubspot_refused` is now `invalid_input`, `forbidden`,
  `conflict` or `provider_rejected` by HTTP status; `hubspot_unauthorized`, `hubspot_not_found`,
  `hubspot_rate_limited` and `hubspot_unreachable` are `unauthorized`, `not_found`, `rate_limited` and
  `upstream_unavailable`. A `<node>.test.json` beside each contract.
- 0.1.0: first release.
