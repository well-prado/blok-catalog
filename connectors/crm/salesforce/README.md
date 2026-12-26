# salesforce

Upserts Salesforce records by external id and runs SOQL queries through the REST API.

| Node | What it does | Effects |
|---|---|---|
| `salesforce/upsert@1` | `PATCH /services/data/vXX.X/sobjects/{sobject}/{externalIdField}/{externalId}` with `fields` as the body: `{sobject, externalIdField, externalId, fields}` → `{status: "created" \| "updated", id}` (201 created; 200, or 204 before API 46.0, updated) | `salesforce.write` |
| `salesforce/query@1` | `GET /services/data/vXX.X/query?q=` (`queryAll` with `all: true`): `{soql}` or `{nextRecordsUrl}` → `{totalSize, done, records, nextRecordsUrl}` (one page, up to 2,000 records) | `salesforce.read` |
| `salesforce/get-record@1` | Reads a record of any object, all its fields or only some. `{sobject, recordId, fields?}` → `{id, record}` | none |
| `salesforce/create-record@1` | Creates a record of any object. With an external id, salesforce/upsert@1 never creates two. `{sobject, fields}` → `{status, id?}` | `salesforce.write` |
| `salesforce/update-record@1` | Changes fields of a record. Only what is given changes. `{sobject, recordId, fields}` → `{id}` | `salesforce.write` |
| `salesforce/delete-record@1` | Sends a record to the recycle bin. `{sobject, recordId}` → `{deleted}` | `salesforce.delete` |
| `salesforce/search@1` | Finds words in every searchable field of the objects given. `{text, sobjects, limit?}` → `{records}` | none |
| `salesforce/describe-object@1` | Lists an object's fields: their names, types, and which are needed to create one. `{sobject}` → `{label, fields}` | none |

The node checks every sObject and field name (`^[A-Za-z][A-Za-z0-9_]*$`, so `Order__c` passes and `a/../b` does not)
before sending. `query` sends the SOQL as given: quote and escape values yourself (a `'` inside a value is `\'`), or
pass only values your workflow controls. A `nextRecordsUrl` must be the path a previous answer gave
(`/services/data/vXX.X/query/<locator>`): a URL to another host is refused, so the token never leaves the instance.

Errors, the catalog's common codes: `invalid_input` (an input the node refuses before sending, or a 400:
`INVALID_FIELD`, `MALFORMED_QUERY`), `unauthorized` (401 `INVALID_SESSION_ID`: an expired or revoked token),
`forbidden` (403 `INSUFFICIENT_ACCESS`), `not_found` (upsert: 404, an unknown sObject or external id field),
`conflict` (upsert: 300, more than one record with that external id, or `DUPLICATE_VALUE`), `quota_exceeded` (403
`REQUEST_LIMIT_EXCEEDED`: the org's daily API requests), `rate_limited` (429, or the concurrent long-request limit),
`provider_rejected` (any other 4xx), `upstream_unavailable` (a 5xx, a refused or dropped connection), `timeout` (no
answer in 15 s).

## Connection

`salesforce`, provider `salesforce`:

- `instanceUrl`: the org's instance, e.g. `https://acme.my.salesforce.com` (`instance_url` in the OAuth answer).
- `accessToken`: an OAuth access token from a Connected App (client credentials or JWT bearer flow). It travels
  only in the `Authorization` header and never appears in an error. BLOK renews it for a
  connected account ([Signing in](#signing-in)).
- `apiVersion` (optional): default `v62.0`.
- `apiBase` (optional): overrides `instanceUrl` as the base; the tests point it at the fake.

```bash
blokctl connection add salesforce --name salesforce --field instanceUrl=https://acme.my.salesforce.com --field accessToken=<token>
```

## Writing twice

`upsert` is keyed by the external id: the same PATCH twice leaves one record, so a retried step is safe (`timeout`
is retryable). `query` only reads.

## Use it

`examples/salesforce-lead.json` is ejected as `workflows/v1/salesforce-lead/salesforce-lead.json`: `POST
/crm/salesforce/lead` for a signed-in caller, rate limited, every error code given a status; it upserts a Lead by an
`Email__c` External ID field and reads it back.

## Fake and tests

`fake/server.ts` is the sObject upsert and the SOQL query with pages (two records a page) on `kit/fake-http.ts`, with
Salesforce's `[{message, errorCode}]` errors: a wrong token answers 401, an unknown field 400, an unknown sObject
404, two records with the external id 300, a malformed query 400; a test scripts 403, 429, 5xx or a dropped
connection. Each node also carries `<name>.test.json` for `blokctl test` (cases that need no network).

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token, to bind as instanceUrl and accessToken
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "lead",
    "node": "salesforce/upsert@1",
    "inputs": {
      "sobject": "Lead",
      "externalIdField": "Email__c",
      "externalId": "${request.body.email}",
      "fields": {
        "LastName": "${request.body.lastName}",
        "Company": "${request.body.company}",
        "LeadSource": "Web"
      }
    },
    "connect": {
      "salesforce": "salesforce"
    }
  },
  {
    "name": "read",
    "node": "salesforce/query@1",
    "inputs": {
      "soql": "SELECT Id, Name, Status FROM Lead WHERE Id = '${lead.id}'"
    },
    "connect": {
      "salesforce": "salesforce"
    }
  }
]
```

## More steps

```json
{ "name": "getRecord", "node": "salesforce/get-record@1", "inputs": { "sobject": "Contact", "recordId": "003000000000001AAA", "fields": [ "Id", "Email" ] }, "connect": { "salesforce": "salesforce" } }
```

```json
{ "name": "createRecord", "node": "salesforce/create-record@1", "inputs": { "sobject": "Lead", "fields": { "LastName": "Dias", "Company": "Blok" } }, "connect": { "salesforce": "salesforce" } }
```

```json
{ "name": "updateRecord", "node": "salesforce/update-record@1", "inputs": { "sobject": "Contact", "recordId": "003000000000001AAA", "fields": { "Title": "CTO" } }, "connect": { "salesforce": "salesforce" } }
```

```json
{ "name": "deleteRecord", "node": "salesforce/delete-record@1", "inputs": { "sobject": "Contact", "recordId": "003000000000001AAA" }, "connect": { "salesforce": "salesforce" } }
```

```json
{ "name": "search", "node": "salesforce/search@1", "inputs": { "text": "ana", "sobjects": [ { "name": "Contact", "fields": [ "Id", "Name" ] } ] }, "connect": { "salesforce": "salesforce" } }
```

```json
{ "name": "describeObject", "node": "salesforce/describe-object@1", "inputs": { "sobject": "Lead" }, "connect": { "salesforce": "salesforce" } }
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add salesforce --name salesforce-app --field clientId=... --field clientSecret=...
blokctl connection connect salesforce --connector salesforce
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. For a sandbox, or an org with its own sign-in address, give the client connection a
`domain` field (`test.salesforce.com`, `acme.my.salesforce.com`). `instanceUrl` comes with the token. Salesforce does
not say how long a token lasts: BLOK renews it every hour. If the org ends sessions sooner, lower `expiresIn` in
blok.json.

## Changelog

- 0.2.1: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
### 0.2.0 - 2026-12-24

- `salesforce/get-record@1`, `salesforce/create-record@1`, `salesforce/update-record@1`, `salesforce/delete-record@1`, `salesforce/search@1` and `salesforce/describe-object@1`.

### 0.1.0 - 2026-12-20

- First release: `salesforce/upsert@1` and `salesforce/query@1` (CAT-21).
