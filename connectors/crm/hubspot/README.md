# hubspot

Upserts and reads contacts and creates deals in HubSpot CRM through the CRM v3 API.

| Node | What it does | Effects |
|---|---|---|
| `hubspot/upsert-contact@1` | `POST /crm/v3/objects/contacts/batch/upsert` with `idProperty: "email"`: `{email, properties?}` → `{status: "created" \| "updated", id, email}` | `hubspot.write` |
| `hubspot/create-deal@1` | `POST /crm/v3/objects/deals`: `{properties: {dealname, ...}, contactId?}` → `{status: "created", id, createdAt}`; `contactId` adds the HubSpot-defined deal-to-contact association (type 3) | `hubspot.write` |
| `hubspot/get-contact@1` | `GET /crm/v3/objects/contacts/{id}` (or `?idProperty=email`): `{id? \| email?, properties?}` → `{id, properties, createdAt, updatedAt, archived}` | none |

Errors, the same on every node: `hubspot_unauthorized` (401), `hubspot_not_found` (404: an unknown contact),
`hubspot_refused` (400 `VALIDATION_ERROR`, 403 `MISSING_SCOPES`, 409, or a 207 whose input failed),
`hubspot_rate_limited` (429; HubSpot's message names the limit hit), `hubspot_unreachable` (no answer, a dropped
connection, a 5xx).

## Connection

`hubspot`, provider `hubspot`:

- `token`: a private app access token with `crm.objects.contacts.read`, `crm.objects.contacts.write` and
  `crm.objects.deals.write`. It travels only in the `Authorization` header and never appears in an error.
- `apiBase` (optional): default `https://api.hubapi.com`; the tests point it at the fake.

```bash
blokctl connection add hubspot --name hubspot --field token=<private app token>
```

## Writing twice

`upsert-contact` is keyed by email, so running it again updates the same contact: it always acts. (After a lost answer
the replay reports `updated` for a contact the first try created.) HubSpot takes no idempotency key on deal creation, so
`create-deal` creates only when `ctx.stepStarts` is 1; a step that has started before answers
`{"status": "maybe_created"}`, and `hubspot_unreachable` says the deal may have been created.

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
